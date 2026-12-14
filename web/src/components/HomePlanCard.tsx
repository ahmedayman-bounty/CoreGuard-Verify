/* The homepage hero card is the real widget, not a hand-copied preview.
 *
 * One source of truth: `web/public/sdk/cg-bnpl-widget.js`. A change to the
 * card reaches the homepage, the BNPL page, docs and every partner embed at
 * the same time.
 */

import React, { useEffect, useRef, useState } from 'react';
import { currentLang, onLangChange } from '../lib/i18n';

type WidgetWindow = Window & {
  CoreGuardBNPL?: {
    mountBnpl?: (opts: Record<string, unknown>) => Promise<unknown> | unknown;
  };
};

export function HomePlanCard() {
  const slot = useRef<HTMLDivElement>(null);
  const [lang, setLang] = useState(currentLang);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLang(currentLang());
    return onLangChange((next) => setLang(next));
  }, []);

  useEffect(() => {
    let alive = true;
    const el = slot.current;
    if (!el) return;
    setFailed(false);
    el.innerHTML = '';

    void (async () => {
      try {
        const win = window as WidgetWindow;
        if (!win.CoreGuardBNPL?.mountBnpl) {
          await new Promise<void>((resolve, reject) => {
            const script = document.createElement('script');
            script.type = 'module';
            script.src = '/sdk/cg-bnpl-widget.js';
            script.onload = () => resolve();
            script.onerror = () => reject(new Error('widget load failed'));
            document.head.appendChild(script);
          });
        }
        if (!alive) return;
        const api = (window as WidgetWindow).CoreGuardBNPL;
        if (!api?.mountBnpl) throw new Error('widget missing');
        const result = api.mountBnpl({
          element: el,
          amountUsd: '100',
          tranches: 4,
          referencePriceUsd: '1',
          lang: lang === 'ar' ? 'ar' : 'en',
          endpoint: location.origin,
          ctaUrl: '/bnpl.html',
        });
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch(() => {
            /* the widget renders its own honest unavailable state */
          });
        }
      } catch {
        if (alive) setFailed(true);
      }
    })();

    return () => {
      alive = false;
      if (el) el.innerHTML = '';
    };
  }, [lang]);

  if (failed) {
    return (
      <div className="home-plan-fallback card">
        <strong>Installments in Pi only</strong>
        <p className="small muted mt-8">The live plan preview could not load. Open the plan builder for today’s numbers.</p>
        <a className="btn btn-primary btn-block mt-14" href="/bnpl.html">
          Open the plan builder
        </a>
      </div>
    );
  }

  return (
    <div className="home-plan-card">
      <span className="home-plan-label">Live plan preview</span>
      <div ref={slot} className="home-plan-slot" />
    </div>
  );
}
