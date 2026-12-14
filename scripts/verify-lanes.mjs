#!/usr/bin/env node
// Dual-lane check.
//
// One repository serves the testnet app and the mainnet app as two separate
// deployments. This script proves the parts that must not drift:
//
//   1. a testnet process reports lane=testnet and guard=ENFORCED;
//   2. a mainnet process reports lane=mainnet, still sandbox without a key;
//   3. a mainnet process refuses to start on a data directory that already
//      holds testnet evidence;
//   4. the same directory starts only with the explicit PI_ALLOW_MIXED_LANE=1,
//      and the bypass is visible in /api/config.
//
// It uses temp directories and high ports. No Pi credentials, no network.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const dirs = [];
let pass = 0;
const failures = [];

const ok = (name, condition, detail = '') => {
  if (condition) {
    pass += 1;
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function dataDir(label) {
  const dir = mkdtempSync(path.join(tmpdir(), `cg-lane-${label}-`));
  dirs.push(dir);
  return dir;
}

function start({ port, dir, network, allowMixed = false }) {
  const child = spawn(process.execPath, ['server/index.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      PI_DATA_DIR: dir,
      PI_NETWORK: network,
      PI_PLATFORM_BASE: 'http://127.0.0.1:9',
      PI_API_KEY: '',
      PI_LOG_REQUESTS: '0',
      ...(allowMixed ? { PI_ALLOW_MIXED_LANE: '1' } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => (out += String(d)));
  child.stderr.on('data', (d) => (out += String(d)));
  return { child, output: () => out };
}

async function waitFor(port, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(120);
  }
  return false;
}

async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  const started = Date.now();
  while (child.exitCode === null && Date.now() - started < 4000) await sleep(80);
  if (child.exitCode === null) child.kill('SIGKILL');
}

async function getConfig(port) {
  const res = await fetch(`http://127.0.0.1:${port}/api/config`);
  return res.json();
}

const TESTNET_PORT = 3451;
const MAINNET_PORT = 3452;

console.log('\nLane identity');
{
  const server = start({ port: TESTNET_PORT, dir: dataDir('testnet'), network: 'testnet' });
  try {
    ok('testnet server starts', await waitFor(TESTNET_PORT), server.output().slice(0, 300));
    const cfg = await getConfig(TESTNET_PORT);
    const health = await (await fetch(`http://127.0.0.1:${TESTNET_PORT}/api/health`)).json();
    ok('testnet config lane', cfg.lane === 'testnet', String(cfg.lane));
    ok('testnet config guard', cfg.laneGuard === 'ENFORCED', String(cfg.laneGuard));
    ok('testnet lanes.current', cfg.lanes?.current === 'testnet', String(cfg.lanes?.current));
    ok('testnet health lane', health.lane === 'testnet', String(health.lane));
    ok('sandbox mode is honest', cfg.mode === 'sandbox', String(cfg.mode));
  } finally {
    await stop(server.child);
  }
}

console.log('\nMainnet lane of the same code');
{
  const server = start({ port: MAINNET_PORT, dir: dataDir('mainnet'), network: 'mainnet' });
  try {
    ok('mainnet server starts', await waitFor(MAINNET_PORT), server.output().slice(0, 300));
    const cfg = await getConfig(MAINNET_PORT);
    const health = await (await fetch(`http://127.0.0.1:${MAINNET_PORT}/api/health`)).json();
    ok('mainnet config lane', cfg.lane === 'mainnet', String(cfg.lane));
    ok('mainnet network follows the lane', cfg.network === 'mainnet', String(cfg.network));
    ok('mainnet health lane', health.lane === 'mainnet', String(health.lane));
    ok('mainnet without a key stays sandbox', cfg.mode === 'sandbox', String(cfg.mode));
  } finally {
    await stop(server.child);
  }
}

console.log('\nMixed evidence is refused at boot');
{
  const dir = dataDir('mixed');
  writeFileSync(
    path.join(dir, 'receipts.ndjson'),
    JSON.stringify({ receiptId: 'rcpt_lane_probe', network: 'testnet', verdict: 'ALLOW', subject: {} }) + '\n',
  );
  const server = start({ port: 3453, dir, network: 'mainnet' });
  const code = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve('timeout'), 12000);
    server.child.on('exit', (value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
  ok('mainnet exits on testnet evidence', code === 1, `exit ${code}`);
  const output = server.output();
  ok('the refusal names the lane', /REFUSING TO START/.test(output) && /testnet evidence/.test(output), output.slice(0, 240));
  ok('the refusal offers the bypass', /PI_ALLOW_MIXED_LANE=1/.test(output));
  await stop(server.child);
}

console.log('\nThe bypass is explicit and visible');
{
  const dir = dataDir('bypass');
  writeFileSync(
    path.join(dir, 'receipts.ndjson'),
    JSON.stringify({ receiptId: 'rcpt_lane_probe', network: 'testnet', verdict: 'ALLOW', subject: {} }) + '\n',
  );
  const server = start({ port: 3454, dir, network: 'mainnet', allowMixed: true });
  try {
    ok('bypass server starts', await waitFor(3454), server.output().slice(0, 300));
    const cfg = await getConfig(3454);
    ok('bypass is reported', cfg.laneGuard === 'BYPASSED', String(cfg.laneGuard));
    ok('lane is still mainnet', cfg.lane === 'mainnet', String(cfg.lane));
  } finally {
    await stop(server.child);
  }
}

for (const dir of dirs) {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

console.log(`\n${pass} checks passed, ${failures.length} failed`);
if (failures.length) {
  console.log('failed: ' + failures.join(' | '));
  process.exit(1);
}
