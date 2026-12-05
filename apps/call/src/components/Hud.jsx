import { useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useGlass, useGlassTabs } from '../lib/glass';

// The floating glass slab both shells share; its tabs carry the liquid lens.
export function Hud({ className = 'hud', children }) {
  const ref = useRef(null);
  useGlass(ref, { bezel: 20, scale: 44, blur: 1.5, chroma: 0.25, saturate: 1.8 });
  return <header ref={ref} className={className}>{children}</header>;
}

export function HudTabs({ label, children }) {
  const ref = useRef(null);
  const { pathname, search } = useLocation();
  useGlassTabs(ref, pathname + search);
  return <nav ref={ref} className="hud-tabs" aria-label={label}>{children}<i className="hud-lens" aria-hidden="true" /></nav>;
}
