import { useRef } from 'react';
import { useGlassTabs } from '../../lib/glass';

// Reusable liquid-glass segmented control using OpVAL's refractive lens (`lib/glass.js`).
// Every child button uses `.hud-tab` (with `.on` on the active option) so the clear glass
// bubble swells on press and slides between choices with real refraction.
export default function GlassSegment({ value, label, role = 'tablist', className = '', children }) {
  const ref = useRef(null);
  useGlassTabs(ref, value);
  return (
    <div ref={ref} className={`hp-gseg ${className}`.trim()} role={role} aria-label={label}>
      {children}
      <i className="hud-lens" aria-hidden="true" />
    </div>
  );
}
