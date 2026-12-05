import { useLayoutEffect } from 'react';

// Liquid glass, after aave.com/design/building-glass-for-the-web and soon.work: a displacement
// map shaped like the element bends whatever is behind it through a curved rim (feDisplacementMap),
// with the red and blue channels bent a little more and less than green for the colour fringe.
// Only Chromium runs an SVG filter inside backdrop-filter, so everyone else keeps the CSS
// fallback (blur + saturate) written next to each var(--lg...) in app.css.
export const refracts = typeof navigator !== 'undefined' && Boolean(navigator.userAgentData?.brands?.some(b => /Chrom/.test(b.brand)));

let svg;
let seq = 0;
const NS = 'http://www.w3.org/2000/svg';

// Red and green carry the x and y push for each pixel: neutral (128) on the flat face, pointing
// inward across the rim, steepest at the very edge like the side of a lens. Computed for one
// quadrant of the rounded rect and mirrored, so the work is a quarter of the pixels.
export function lensMap(w, h, r, bezel) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const hw = w / 2, hh = h / 2;
  for (let y = 0; y < Math.ceil(hh); y++) {
    for (let x = 0; x < Math.ceil(hw); x++) {
      // Distance in from the rounded-rect edge, and the outward normal there (top-left quadrant).
      const px = hw - (x + 0.5), py = hh - (y + 0.5);
      const qx = px - (hw - r), qy = py - (hh - r);
      let inside, nx, ny;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        inside = r - len; nx = qx / len; ny = qy / len;
      } else if (qx > qy) { inside = r - qx; nx = 1; ny = 0; }
      else { inside = r - qy; nx = 0; ny = 1; }
      const t = Math.min(Math.max(inside / bezel, 0), 1);
      const m = inside < 0 ? 0 : 1 - Math.sqrt(1 - (1 - t) ** 2);
      // Outward normal in this quadrant points up-left (-x, -y); sample inward means +x, +y.
      const dx = nx * m, dy = ny * m;
      for (const [sx, sy, X, Y] of [[1, 1, x, y], [-1, 1, w - 1 - x, y], [1, -1, x, h - 1 - y], [-1, -1, w - 1 - x, h - 1 - y]]) {
        const i = (Y * w + X) * 4;
        d[i] = 128 + 127 * dx * sx; d[i + 1] = 128 + 127 * dy * sy; d[i + 2] = 128; d[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

// One <filter> for one element size. Returns its url() and a remover.
export function glassFilter(w, h, { radius, bezel, scale, chroma = 0.15, blur = 0, saturate = 1.5 }) {
  if (!svg) {
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    document.body.append(svg);
  }
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const r = Math.min(radius, w / 2, h / 2);
  const id = `lg${++seq}`;
  const f = document.createElementNS(NS, 'filter');
  f.id = id;
  for (const [k, v] of Object.entries({ x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  const bent = (s, res) => `<feDisplacementMap in="soft" in2="map" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="${res}"/>`;
  f.innerHTML = `
    <feGaussianBlur in="SourceGraphic" stdDeviation="${blur}" edgeMode="duplicate" result="soft"/>
    <feImage href="${lensMap(w, h, r, Math.min(bezel, r || bezel))}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>
    ${bent(scale * (1 + chroma), 'rb')}${bent(scale, 'gb')}${bent(scale * (1 - chroma), 'bb')}
    <feColorMatrix in="rb" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
    <feColorMatrix in="gb" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
    <feColorMatrix in="bb" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b"/>
    <feBlend in="r" in2="g" mode="screen" result="rg"/>
    <feBlend in="rg" in2="b" mode="screen" result="rgb"/>
    <feColorMatrix in="rgb" type="saturate" values="${saturate}"/>`;
  svg.append(f);
  return { url: `url(#${id})`, remove: () => f.remove() };
}

// Keeps --lg on an element pointed at a filter matching its current size and corner radius.
export function useGlass(ref, opts, on = true) {
  const key = JSON.stringify(opts);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!refracts || !on || !el) return;
    const o = JSON.parse(key);
    let cur;
    let size = '';
    const ro = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      const next = `${Math.round(width)}x${Math.round(height)}`;
      if (next === size || !width || !height) return;
      size = next;
      cur?.remove();
      cur = glassFilter(width, height, { radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, ...o });
      el.style.setProperty('--lg', cur.url);
    });
    ro.observe(el);
    return () => { ro.disconnect(); cur?.remove(); el.style.removeProperty('--lg'); };
  }, [ref, key, on]);
}

// The tab bar's lens: a clear glass pill sitting on the current tab. Press anywhere on the track
// and it swells into a bubble under your finger, bending the labels it passes over; let go and
// it settles on the nearest tab and opens it. Keyboard and plain link behaviour stay native.
export function useGlassTabs(ref, active) {
  useLayoutEffect(() => {
    const nav = ref.current;
    if (!nav) return;
    let filters = [];
    let lensSize = '';
    let drag = null;
    let swallow = false;
    const tabs = () => [...nav.querySelectorAll('.hud-tab')];
    const place = (x, w) => { nav.style.setProperty('--lx', `${x}px`); nav.style.setProperty('--lw', `${w}px`); };
    const lens = (w, h) => {
      if (!refracts || `${w}x${h}` === lensSize || !w) return;
      lensSize = `${w}x${h}`;
      filters.forEach(f => f.remove());
      const rest = glassFilter(w, h, { radius: h / 2, bezel: h * 0.4, scale: 10, chroma: 0.2, saturate: 1.3 });
      // Pressed, the bubble is 20px wider and 28px taller (app.css); its map matches that box.
      const pw = w + 20, ph = h + 28;
      const press = glassFilter(pw, ph, { radius: ph / 2, bezel: ph * 0.42, scale: 34, chroma: 0.35, saturate: 1.6 });
      filters = [rest, press];
      nav.style.setProperty('--lens', rest.url);
      nav.style.setProperty('--lens-press', press.url);
    };
    const rest = (tab = nav.querySelector('.hud-tab.on')) => {
      place(tab ? tab.offsetLeft : 0, tab ? tab.offsetWidth : 0);
      if (tab) lens(tab.offsetWidth, tab.offsetHeight);
    };
    const follow = e => {
      const r = nav.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - r.left - drag.w / 2, 0), r.width - drag.w);
      place(x, drag.w);
    };
    const nearest = e => {
      const r = nav.getBoundingClientRect();
      const x = e.clientX - r.left;
      return tabs().reduce((best, t) => (Math.abs(t.offsetLeft + t.offsetWidth / 2 - x) < Math.abs(best.offsetLeft + best.offsetWidth / 2 - x) ? t : best));
    };
    const down = e => {
      if (e.button !== 0 || !tabs().length) return;
      const w = parseFloat(nav.style.getPropertyValue('--lw')) || tabs()[0].offsetWidth;
      drag = { w };
      nav.setPointerCapture(e.pointerId);
      nav.dataset.press = '';
      follow(e);
    };
    const move = e => { if (drag) follow(e); };
    const up = e => {
      if (!drag) return;
      drag = null;
      delete nav.dataset.press;
      const tab = nearest(e);
      rest(tab);
      // Captured pointers deliver their click to the track, not the link: open the tab here
      // and drop the browser's own click for this gesture.
      swallow = true;
      setTimeout(() => { swallow = false; });
      tab.click();
    };
    const cancel = () => { drag = null; delete nav.dataset.press; rest(); };
    const click = e => { if (swallow && e.isTrusted) { e.preventDefault(); e.stopPropagation(); } };
    nav.addEventListener('pointerdown', down);
    nav.addEventListener('pointermove', move);
    nav.addEventListener('pointerup', up);
    nav.addEventListener('pointercancel', cancel);
    nav.addEventListener('click', click, true);
    const ro = new ResizeObserver(() => rest());
    ro.observe(nav);
    rest();
    requestAnimationFrame(() => { nav.dataset.ready = ''; });
    return () => {
      ro.disconnect();
      filters.forEach(f => f.remove());
      nav.removeEventListener('pointerdown', down);
      nav.removeEventListener('pointermove', move);
      nav.removeEventListener('pointerup', up);
      nav.removeEventListener('pointercancel', cancel);
      nav.removeEventListener('click', click, true);
    };
  }, [ref, active]);
}
