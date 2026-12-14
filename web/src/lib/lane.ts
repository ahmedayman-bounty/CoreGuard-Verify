/* Lane health: the small, read-only probe behind the lane rail and the footer.
 *
 * It asks the deployment it is already on. It never probes the other lane,
 * because a browser request to another origin would either fail CORS or leak
 * a visitor to a deployment they did not choose. The other lane is a link,
 * not a measurement.
 */

import { useEffect, useState } from 'react';

export interface LaneHealth {
  ok: boolean;
  lane: string;
  mode: string;
  version?: string;
  uptime?: number;
  receipts?: number;
  error?: string;
}

let cache: LaneHealth | null = null;
let inflight: Promise<LaneHealth> | null = null;
const listeners = new Set<(h: LaneHealth) => void>();

async function readHealth(): Promise<LaneHealth> {
  try {
    const res = await fetch('/api/health', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error(`health ${res.status}`);
    const data = (await res.json()) as {
      ok?: boolean;
      lane?: string;
      network?: string;
      mode?: string;
      version?: string;
      uptime?: number;
      evidence?: { receipts?: number };
    };
    return {
      ok: data.ok === true,
      lane: String(data.lane || data.network || ''),
      mode: String(data.mode || ''),
      version: data.version,
      uptime: typeof data.uptime === 'number' ? data.uptime : undefined,
      receipts: typeof data.evidence?.receipts === 'number' ? data.evidence.receipts : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      lane: '',
      mode: '',
      error: err instanceof Error ? err.message : 'health unavailable',
    };
  }
}

export function refreshLaneHealth(): Promise<LaneHealth> {
  if (!inflight) {
    inflight = readHealth().then((h) => {
      cache = h;
      inflight = null;
      for (const fn of listeners) fn(h);
      return h;
    });
  }
  return inflight;
}

export function useLaneHealth(refreshMs = 30000): LaneHealth | null {
  const [health, setHealth] = useState<LaneHealth | null>(cache);
  useEffect(() => {
    let alive = true;
    listeners.add(setHealth);
    if (!cache) void refreshLaneHealth();
    const timer = refreshMs > 0 ? window.setInterval(() => void refreshLaneHealth(), refreshMs) : 0;
    return () => {
      alive = false;
      listeners.delete(setHealth);
      if (timer) window.clearInterval(timer);
      // `alive` is read by the listener contract above; keep the linter honest.
      void alive;
    };
  }, [refreshMs]);
  return health;
}

/** 3720 -> "1h 2m". Compact, no locale-specific words. */
export function formatUptime(seconds?: number): string {
  if (!seconds || seconds < 0) return '—';
  const s = Math.floor(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}
