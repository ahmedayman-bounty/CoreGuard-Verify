/* Public config context.
 *
 * Kept in its own module so the chrome components can read the lane without
 * importing Layout (which imports them). Layout re-exports both names, so
 * every existing page import keeps working.
 */

import React, { createContext, useContext, useEffect, useState } from 'react';
import { loadConfig } from './session';
import type { PublicConfig } from './types';

const ConfigContext = createContext<PublicConfig | null>(null);

export function useConfig(): PublicConfig | null {
  return useContext(ConfigContext);
}

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [cfg, setCfg] = useState<PublicConfig | null>(null);
  useEffect(() => {
    let alive = true;
    loadConfig().then((c) => {
      if (alive) setCfg(c);
    });
    return () => {
      alive = false;
    };
  }, []);
  return <ConfigContext.Provider value={cfg}>{children}</ConfigContext.Provider>;
}
