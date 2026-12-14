// Lane identity.
//
// One repository serves two Pi apps: the testnet app and the mainnet app.
// They run as separate deployments with separate data directories. Nothing
// here moves funds; it only makes the lane explicit so one deployment can
// never present another lane's evidence as its own.
//
// The rule is deliberately narrow: a receipt that names a known network other
// than this process's network is a boot error. Receipts that name no network
// (older records) are left alone, because inventing a lane for them would be
// worse than admitting the record does not say.

export const LANES = Object.freeze(['testnet', 'mainnet']);

/** Read a lane id from any of the shapes the codebase uses. */
export function normalizeLane(value, fallback = '') {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  const tail = raw.includes(':') ? raw.split(':').pop() : raw;
  if (tail === 'mainnet' || tail === 'testnet') return tail;
  return fallback;
}

function cleanUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Public lane description. It never claims that the other deployment exists:
 * `testnet`/`mainnet` stay null until an operator sets the URL.
 */
export function lanePublic(env = process.env) {
  const current = normalizeLane(env.PI_NETWORK, 'testnet');
  return {
    current,
    testnet: cleanUrl(env.PI_TESTNET_URL),
    mainnet: cleanUrl(env.PI_MAINNET_URL),
    other: current === 'mainnet' ? 'testnet' : 'mainnet',
    guard: String(env.PI_ALLOW_MIXED_LANE || '').trim() === '1' ? 'BYPASSED' : 'ENFORCED',
  };
}

/**
 * First receipt that names a known lane other than `lane`.
 * Returns null when every receipt is same-lane or lane-less.
 */
export function findForeignLaneReceipt(receipts, lane) {
  const wanted = normalizeLane(lane);
  if (!wanted || !Array.isArray(receipts)) return null;
  for (const receipt of receipts) {
    const named = normalizeLane(receipt?.network ?? receipt?.subject?.network);
    if (named && named !== wanted) {
      return {
        receiptId: String(receipt?.receiptId || 'unknown'),
        network: named,
      };
    }
  }
  return null;
}

/** One sentence an operator can act on, with no secret and no stack trace. */
export function laneMismatchMessage({ lane, foreign, dataDir }) {
  return (
    `this ${lane} deployment has ${foreign.network} evidence in its data directory ` +
    `(${foreign.receiptId}${dataDir ? `, ${dataDir}` : ''}). ` +
    `Use one PI_DATA_DIR per lane, or set PI_ALLOW_MIXED_LANE=1 to accept mixed evidence on purpose.`
  );
}
