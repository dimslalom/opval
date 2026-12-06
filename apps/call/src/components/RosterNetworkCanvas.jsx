import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { IconArrowRight, IconArrowsExchange, IconX } from '@tabler/icons-react';
import { buildMediaMap, getCachedImage, logoBackingColor } from '../lib/graphMedia';
import { buildTransferRing, playerTimeline, regionLabel } from '../lib/rosterNetwork';
import { rosterDay } from '../lib/time';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const IN_COLOR = '#38d9a9';   // Incoming transfer (teal)
const OUT_COLOR = '#ff4655';  // Outgoing transfer (Opval crimson)
const CROSS_COLOR = '#f6c878'; // Cross-region import (gold)

function yearOf(seconds) {
  return seconds ? new Date(seconds * 1000).getUTCFullYear() : '';
}

function quadPoint(sx, sy, qx, qy, ex, ey, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * sx + 2 * mt * t * qx + t * t * ex,
    y: mt * mt * sy + 2 * mt * t * qy + t * t * ey,
  };
}

function buildArcGeometry(a, b, R, nodeR, hasReverse) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const chord = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const span = clamp(chord / (2 * R), 0, 1);
  const pull = 0.56 + 0.2 * (1 - span);

  // Pull toward ring center (0,0) for bundled chord aesthetics
  let qx = mx * (1 - pull);
  let qy = my * (1 - pull);

  // Separate bidirectional pairs (A -> B and B -> A) laterally so both stay distinct
  if (hasReverse) {
    const nx = -(b.y - a.y) / chord;
    const ny = (b.x - a.x) / chord;
    const sep = clamp(chord * 0.08, 12, 26);
    qx += nx * sep;
    qy += ny * sep;
  }

  // Trim start and end cleanly outside the team node halo
  const startPad = nodeR + 5;
  const endPad = nodeR + 8;
  const dx1 = qx - a.x;
  const dy1 = qy - a.y;
  const l1 = Math.hypot(dx1, dy1) || 1;
  const sx = a.x + (dx1 / l1) * startPad;
  const sy = a.y + (dy1 / l1) * startPad;

  const dx2 = qx - b.x;
  const dy2 = qy - b.y;
  const l2 = Math.hypot(dx2, dy2) || 1;
  const ex = b.x + (dx2 / l2) * endPad;
  const ey = b.y + (dy2 / l2) * endPad;

  const angle = Math.atan2(ey - qy, ex - qx);
  const arrowSize = 7;
  const a1x = ex - arrowSize * Math.cos(angle - 0.44);
  const a1y = ey - arrowSize * Math.sin(angle - 0.44);
  const a2x = ex - arrowSize * Math.cos(angle + 0.44);
  const a2y = ey - arrowSize * Math.sin(angle + 0.44);

  return {
    sx, sy, qx, qy, ex, ey,
    d: `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
    arrowPoints: `${ex.toFixed(1)},${ey.toFixed(1)} ${a1x.toFixed(1)},${a1y.toFixed(1)} ${a2x.toFixed(1)},${a2y.toFixed(1)}`,
    mid: quadPoint(sx, sy, qx, qy, ex, ey, hasReverse ? 0.56 : 0.5),
  };
}

function describeSectorArc(r, startAngle, endAngle, flipForText = false) {
  const x1 = r * Math.cos(startAngle);
  const y1 = r * Math.sin(startAngle);
  const x2 = r * Math.cos(endAngle);
  const y2 = r * Math.sin(endAngle);
  const large = endAngle - startAngle > Math.PI ? 1 : 0;
  if (flipForText) {
    return `M ${x2.toFixed(1)} ${y2.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${large} 0 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function HoverCard({ hover, network, media, ring }) {
  if (!hover) return null;
  const { kind, x, y, width, height } = hover;
  const cardW = kind === 'edge' ? 256 : 228;
  const cardH = kind === 'edge' ? 140 : 94;
  let left = x + 18;
  let top = y - cardH / 2;
  if (left + cardW > width - 16) left = x - cardW - 18;
  left = clamp(left, 12, Math.max(12, width - cardW - 12));
  top = clamp(top, 72, Math.max(72, height - cardH - 16));

  if (kind === 'edge') {
    const pipe = hover.pipe;
    const fromTeam = network.nodes.get(pipe.from);
    const toTeam = network.nodes.get(pipe.to);
    const shown = pipe.transfers.slice(0, 5);
    const extra = pipe.transfers.length - shown.length;
    return (
      <div className="network-hover-card network-hover-edge" style={{ transform: `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)` }} aria-hidden="true">
        <div className="network-hover-edge-head">
          <strong>{fromTeam?.tag || fromTeam?.label}</strong>
          <IconArrowRight size={14} aria-hidden="true" />
          <strong>{toTeam?.tag || toTeam?.label}</strong>
          <span className="network-hover-edge-count">{pipe.count}</span>
        </div>
        {pipe.crossRegion && <div className="network-hover-cross">Cross-region transfer</div>}
        <ul className="network-hover-players">
          {shown.map(move => (
            <li key={move.id}>
              <span>{move.playerLabel}</span>
              <small className={move.active ? 'is-live' : undefined}>
                {move.active ? 'Active' : yearOf(move.movedAt)}
              </small>
            </li>
          ))}
          {extra > 0 && <li className="network-hover-more">+{extra} more</li>}
        </ul>
      </div>
    );
  }

  const node = network.nodes.get(hover.key);
  const info = media.get(hover.key);
  const stat = ring.teamStats.get(hover.key);
  if (!node || !info) return null;

  return (
    <div className="network-hover-card is-team" style={{ transform: `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)` }} aria-hidden="true">
      <div className="network-hover-avatar team" style={{ '--ring': info.accent, background: hover.backing || '#171c29' }}>
        {info.src ? <img src={info.src} alt="" /> : <span>{info.monogram}</span>}
      </div>
      <div className="network-hover-meta">
        <div className="network-hover-name">{node.label}</div>
        <div className="network-hover-sub">
          <span className="network-hover-badge" style={{ '--dot': info.ringColor }}>{regionLabel(node.league)}</span>
          {stat && <span>{stat.rosterCount} roster</span>}
        </div>
        {stat && (
          <div className="network-hover-flow">
            <span className="is-in">+{stat.incoming.length} in</span>
            <span className="is-out">-{stat.outgoing.length} out</span>
          </div>
        )}
      </div>
    </div>
  );
}

function PlayerCareerStrip({ playerKey, network, media, onPickTeam, onClear }) {
  const player = network.nodes.get(playerKey);
  const info = media.get(playerKey);
  const steps = useMemo(() => playerTimeline(network, playerKey), [network, playerKey]);
  if (!player || !steps.length) return null;

  return (
    <div className="network-career-strip" role="region" aria-label={`${player.label} career path`}>
      <div className="network-career-head">
        <span className="network-avatar network-avatar-player network-avatar-sm" style={{ '--ring': info?.ringColor }}>
          {info?.src ? <img src={info.src} alt="" /> : <b>{info?.monogram}</b>}
        </span>
        <div className="network-career-title">
          <strong>{player.label}</strong>
          <small>{steps.length} {steps.length === 1 ? 'team' : 'teams'} tracked</small>
        </div>
        <button type="button" className="network-career-close" aria-label="Clear player focus" onClick={onClear}>
          <IconX size={14} aria-hidden="true" />
        </button>
      </div>
      <ol className="network-career-chain">
        {steps.map((step, i) => {
          const team = network.nodes.get(step.team);
          const teamInfo = media.get(step.team);
          const fromY = yearOf(step.stint.firstSeenAt);
          const toY = step.stint.latest ? 'Now' : yearOf(step.stint.lastSeenAt);
          return (
            <li key={`${step.team}-${i}`}>
              {i > 0 && <IconArrowRight size={13} className="network-career-arrow" aria-hidden="true" />}
              <button
                type="button"
                className={`network-career-node${step.stint.latest ? ' is-latest' : ''}`}
                style={{ '--dot': teamInfo?.accent || teamInfo?.ringColor }}
                onClick={() => onPickTeam(step.team)}
                title={`${team?.label} (${rosterDay(step.stint.firstSeenAt)} – ${step.stint.latest ? 'present' : rosterDay(step.stint.lastSeenAt)})`}
              >
                <span className="network-career-step">{i + 1}</span>
                <b>{team?.tag || team?.label}</b>
                <small>{fromY === toY ? fromY : `${fromY}–${toY}`}</small>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function TransferMatrix({ ring, network, media, focusKey, onPick }) {
  const [hoverCell, setHoverCell] = useState(null);
  const [selectedCell, setSelectedCell] = useState(null);

  const pipeByKey = useMemo(() => new Map(ring.pipelines.map(p => [p.key, p])), [ring.pipelines]);

  // Keep teams that have at least one transfer first, ordered by total transfer volume
  const activeTeams = useMemo(() => {
    const list = ring.teams.filter(t => (ring.teamStats.get(`team-${t.id}`)?.degree ?? 0) > 0);
    return list.length ? list : ring.teams;
  }, [ring]);

  const maxCount = useMemo(() => Math.max(1, ...ring.pipelines.map(p => p.count)), [ring.pipelines]);
  const inspectedKey = hoverCell ?? selectedCell;
  const inspectedPipe = inspectedKey ? pipeByKey.get(inspectedKey) : null;

  if (!activeTeams.length) {
    return <div className="network-matrix-empty">No transfers match these filters.</div>;
  }

  return (
    <div className="network-matrix-stage">
      <div className="network-matrix-head">
        <div>
          <h2>Origin <IconArrowRight size={14} aria-hidden="true" /> Destination Matrix</h2>
          <p>Rows are previous teams, columns are destination teams. Click a cell to inspect the players.</p>
        </div>
        {inspectedPipe && (
          <div className="network-matrix-readout">
            <div className="network-matrix-readout-title">
              <b>{network.nodes.get(inspectedPipe.from)?.tag}</b>
              <IconArrowRight size={13} aria-hidden="true" />
              <b>{network.nodes.get(inspectedPipe.to)?.tag}</b>
              <span>{inspectedPipe.count} {inspectedPipe.count === 1 ? 'move' : 'moves'}</span>
            </div>
            <div className="network-matrix-readout-players">
              {inspectedPipe.transfers.map(m => (
                <button key={m.id} type="button" onClick={() => onPick(m.player)}>
                  {m.playerLabel}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="network-matrix-scroll">
        <table className="network-matrix-table">
          <thead>
            <tr>
              <th className="is-corner">From \ To</th>
              {activeTeams.map(team => {
                const key = `team-${team.id}`;
                const info = media.get(key);
                const isFocus = focusKey === key;
                return (
                  <th key={key} className={isFocus ? 'is-focus' : undefined}>
                    <button type="button" onClick={() => onPick(key)} title={team.label} style={{ '--dot': info?.ringColor }}>
                      {team.tag || team.label}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {activeTeams.map(rowTeam => {
              const rowKey = `team-${rowTeam.id}`;
              const rowInfo = media.get(rowKey);
              const isRowFocus = focusKey === rowKey;
              return (
                <tr key={rowKey} className={isRowFocus ? 'is-focus' : undefined}>
                  <th className="is-row-head">
                    <button type="button" onClick={() => onPick(rowKey)} title={rowTeam.label}>
                      <i className="network-dot" style={{ '--dot': rowInfo?.ringColor }} />
                      <span>{rowTeam.tag || rowTeam.label}</span>
                    </button>
                  </th>
                  {activeTeams.map(colTeam => {
                    const colKey = `team-${colTeam.id}`;
                    if (rowKey === colKey) return <td key={colKey} className="is-diag">·</td>;
                    const pairKey = `${rowKey}->${colKey}`;
                    const pipe = pipeByKey.get(pairKey);
                    if (!pipe) return <td key={colKey} className="is-empty" />;
                    const intensity = 0.28 + (pipe.count / maxCount) * 0.72;
                    const isSel = selectedCell === pairKey;
                    const isFocusEdge = focusKey && (rowKey === focusKey || colKey === focusKey);
                    const tone = focusKey
                      ? (colKey === focusKey ? IN_COLOR : rowKey === focusKey ? OUT_COLOR : (pipe.crossRegion ? CROSS_COLOR : '#73dac4'))
                      : (pipe.crossRegion ? CROSS_COLOR : '#73dac4');
                    return (
                      <td
                        key={colKey}
                        className={`is-hit${isSel ? ' is-selected' : ''}${isFocusEdge ? ' is-lit' : ''}`}
                        style={{
                          '--cell-color': tone,
                          '--cell-alpha': intensity.toFixed(2),
                        }}
                        onMouseEnter={() => setHoverCell(pairKey)}
                        onMouseLeave={() => setHoverCell(null)}
                        onClick={() => setSelectedCell(prev => (prev === pairKey ? null : pairKey))}
                        title={`${rowTeam.tag} → ${colTeam.tag}: ${pipe.transfers.map(m => m.playerLabel).join(', ')}`}
                      >
                        {pipe.count}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function RosterNetworkCanvas({
  ref,
  network,
  view,
  onPick,
  onClearFocus,
  externalHover,
  settings,
  spotlight,
  route,
  viewMode = 'ring',
}) {
  const wrapRef = useRef(null);
  const [size, setSize] = useState({ width: 960, height: 680 });
  const cameraScope = `${view.league}|${viewMode}|${Boolean(settings?.crossRegionOnly)}`;
  const [transformState, setTransformState] = useState({ scope: cameraScope, x: 0, y: 0, k: 1 });
  const transform = transformState.scope === cameraScope ? transformState : { scope: cameraScope, x: 0, y: 0, k: 1 };
  const setTransform = updater => {
    setTransformState(prev => {
      const base = prev.scope === cameraScope ? prev : { scope: cameraScope, x: 0, y: 0, k: 1 };
      const next = typeof updater === 'function' ? updater(base) : updater;
      return { scope: cameraScope, x: next.x, y: next.y, k: next.k };
    });
  };
  const [hoveredTeam, setHoveredTeam] = useState(null);
  const [hoveredEdge, setHoveredEdge] = useState(null);
  const [hoverCard, setHoverCard] = useState(null);
  const [logoVersion, setLogoVersion] = useState(0);
  const panRef = useRef(null);
  const suppressClickUntil = useRef(0);

  const media = useMemo(() => buildMediaMap(network), [network]);
  const ring = useMemo(
    () => buildTransferRing(network, view, {
      league: view.league,
      period: view.period,
      crossRegionOnly: Boolean(settings?.crossRegionOnly),
    }),
    [network, view, settings?.crossRegionOnly],
  );

  // Track canvas container dimensions
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const logoBackings = useMemo(() => {
    void logoVersion;
    const map = new Map();
    for (const team of ring.teams) {
      const key = `team-${team.id}`;
      const info = media.get(key);
      map.set(key, info?.src ? logoBackingColor(info.src) : '#171c29');
    }
    return map;
  }, [ring.teams, media, logoVersion]);
  useEffect(() => {
    let raf = 0;
    let alive = true;
    const onLoad = () => {
      if (!alive || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (alive) setLogoVersion(v => v + 1);
      });
    };
    for (const team of ring.teams) {
      const info = media.get(`team-${team.id}`);
      if (info?.src) getCachedImage(info.src, onLoad);
    }
    return () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ring.teams, media]);

  // Compute unobstructed viewport center (shift left of desktop HUD island, or above mobile dock)
  const layoutCenter = useMemo(() => {
    const isNarrow = size.width <= 720;
    const topPad = 62; // header bar height
    if (isNarrow) {
      const availH = Math.max(240, size.height - topPad - size.height * 0.44);
      return {
        cx: size.width / 2,
        cy: topPad + availH / 2,
        availW: size.width - 28,
        availH: availH - 20,
      };
    }
    const hudReserve = 336;
    const availW = Math.max(320, size.width - hudReserve - 36);
    const availH = Math.max(320, size.height - topPad - 28);
    return {
      cx: 18 + availW / 2,
      cy: topPad + availH / 2,
      availW,
      availH,
    };
  }, [size]);

  // Compute deterministic Ring geometry
  const ringGeo = useMemo(() => {
    const n = ring.teams.length;
    const multiLeague = ring.leagues.length > 1;
    const gapSlots = multiLeague ? 1.45 : 0;
    const totalSlots = n + (multiLeague ? ring.leagues.length * gapSlots : 0);

    // Choose comfortable world-space radius & node radius by density
    const R = n <= 12 ? 215 : n <= 20 ? 250 : n <= 36 ? 305 : 360;
    const nodeR = n <= 12 ? 22 : n <= 20 ? 18 : n <= 36 ? 14.5 : 12.5;
    const useRadialLabels = n > 18;
    const labelReach = useRadialLabels ? (settings?.labelStyle === 'full' ? 92 : 44) : 84;
    const outerMargin = R + nodeR + labelReach + (multiLeague ? 38 : 16);

    const positions = new Map();
    const leagueArcs = [];
    let cursor = 0;

    for (const lg of ring.leagues) {
      const startSlot = cursor;
      for (let i = lg.startIndex; i <= lg.endIndex; i++) {
        const team = ring.teams[i];
        const key = `team-${team.id}`;
        const angle = -Math.PI / 2 + ((cursor + 0.5) / Math.max(1, totalSlots)) * Math.PI * 2;
        positions.set(key, {
          key,
          team,
          angle,
          x: R * Math.cos(angle),
          y: R * Math.sin(angle),
        });
        cursor += 1;
      }
      const endSlot = cursor;
      const startAngle = -Math.PI / 2 + ((startSlot + 0.15) / Math.max(1, totalSlots)) * Math.PI * 2;
      const endAngle = -Math.PI / 2 + ((endSlot - 0.15) / Math.max(1, totalSlots)) * Math.PI * 2;
      const midAngle = (startAngle + endAngle) / 2;
      leagueArcs.push({
        ...lg,
        startAngle,
        endAngle,
        midAngle,
        flipText: Math.sin(midAngle) > 0.08,
      });
      if (multiLeague) cursor += gapSlots;
    }

    const pipeKeys = new Set(ring.pipelines.map(p => p.key));
    const arcs = ring.pipelines.map(pipe => {
      const a = positions.get(pipe.from);
      const b = positions.get(pipe.to);
      if (!a || !b) return null;
      const hasReverse = pipeKeys.has(`${pipe.to}->${pipe.from}`);
      return {
        pipe,
        ...buildArcGeometry(a, b, R, nodeR, hasReverse),
      };
    }).filter(Boolean);

    return { R, nodeR, outerMargin, useRadialLabels, positions, leagueArcs, arcs };
  }, [ring, settings?.labelStyle]);

  // Fit scale so the entire Ring + labels fit effortlessly inside unobstructed canvas
  const fitScale = useMemo(() => {
    const diameter = ringGeo.outerMargin * 2;
    const s = Math.min(layoutCenter.availW / diameter, layoutCenter.availH / diameter);
    return clamp(s, 0.42, 1.38);
  }, [layoutCenter, ringGeo.outerMargin]);

  // Imperative camera API for toolbar (+, -, Fit) and keyboard shortcuts
  useImperativeHandle(ref, () => ({
    getPose: () => ({ x: transform.x, y: transform.y, k: transform.k }),
    zoomIn: () => setTransform(t => ({ ...t, k: clamp(t.k * 1.28, 0.55, 4.5) })),
    zoomOut: () => setTransform(t => ({ ...t, k: clamp(t.k / 1.28, 0.55, 4.5) })),
    fit: () => setTransform({ x: 0, y: 0, k: 1 }),
  }), [transform.x, transform.y, transform.k, cameraScope]);

  // Focus / hover / player-career / spotlight resolution
  const focusedNode = view.focus ? network.nodes.get(view.focus) : null;
  const focusedTeamKey = focusedNode?.type === 'team' ? view.focus : null;
  const focusedPlayerKey = focusedNode?.type === 'player' ? view.focus : null;

  // Player career step arcs on the ring
  const playerCareerSteps = useMemo(() => {
    if (!focusedPlayerKey) return null;
    const steps = playerTimeline(network, focusedPlayerKey);
    const teamSet = new Set(steps.map(s => s.team));
    const moves = [];
    for (let i = 1; i < steps.length; i++) {
      const from = steps[i - 1].team;
      const to = steps[i].team;
      if (from === to) continue;
      const a = ringGeo.positions.get(from);
      const b = ringGeo.positions.get(to);
      if (!a || !b) continue;
      moves.push({
        index: i,
        from,
        to,
        active: Boolean(steps[i].stint.latest),
        ...buildArcGeometry(a, b, ringGeo.R, ringGeo.nodeR, true),
      });
    }
    return { steps, teamSet, moves };
  }, [focusedPlayerKey, network, ringGeo]);

  // Route path arcs across teams (when using "Find a route to...")
  const routeSteps = useMemo(() => {
    if (!route?.path?.length) return null;
    const teamChain = [];
    for (let i = 0; i < route.path.length; i++) {
      const key = route.path[i];
      if (network.nodes.get(key)?.type === 'team') {
        const prevPlayer = i > 0 && network.nodes.get(route.path[i - 1])?.type === 'player' ? route.path[i - 1] : null;
        teamChain.push({ team: key, viaPlayer: prevPlayer });
      }
    }
    const teamSet = new Set(teamChain.map(x => x.team));
    const segments = [];
    for (let i = 1; i < teamChain.length; i++) {
      const a = ringGeo.positions.get(teamChain[i - 1].team);
      const b = ringGeo.positions.get(teamChain[i].team);
      if (!a || !b) continue;
      const via = teamChain[i].viaPlayer ? network.nodes.get(teamChain[i].viaPlayer)?.label : null;
      segments.push({
        index: i,
        from: teamChain[i - 1].team,
        to: teamChain[i].team,
        via,
        ...buildArcGeometry(a, b, ringGeo.R, ringGeo.nodeR, false),
      });
    }
    return { teamSet, segments };
  }, [route, network, ringGeo]);

  // Determine the active highlight team (hover previews transiently; focus stays pinned)
  const externalTeamHover = externalHover && network.nodes.get(externalHover)?.type === 'team' ? externalHover : null;
  const activeTeamKey = hoveredTeam ?? externalTeamHover ?? focusedTeamKey;

  const spotlightTeams = useMemo(() => {
    if (!spotlight?.nodes) return null;
    const set = new Set();
    for (const key of spotlight.nodes) {
      if (network.nodes.get(key)?.type === 'team') set.add(key);
    }
    return set.size ? set : null;
  }, [spotlight, network]);

  const hasHighlight = Boolean(activeTeamKey || hoveredEdge || playerCareerSteps || routeSteps || spotlightTeams);

  // Connected teams for the active focus/hover
  const connectedTeamKeys = useMemo(() => {
    const set = new Set();
    if (hoveredEdge) {
      set.add(hoveredEdge.from);
      set.add(hoveredEdge.to);
      return set;
    }
    if (activeTeamKey) {
      set.add(activeTeamKey);
      for (const pipe of ring.pipelines) {
        if (pipe.from === activeTeamKey) set.add(pipe.to);
        if (pipe.to === activeTeamKey) set.add(pipe.from);
      }
      return set;
    }
    if (playerCareerSteps) return playerCareerSteps.teamSet;
    if (routeSteps) return routeSteps.teamSet;
    if (spotlightTeams) return spotlightTeams;
    return null;
  }, [hoveredEdge, activeTeamKey, ring.pipelines, playerCareerSteps, routeSteps, spotlightTeams]);

  // Wheel zoom (centered around cursor)
  const handleWheel = event => {
    if (viewMode !== 'ring') return;
    event.preventDefault();
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = event.clientX - rect.left - layoutCenter.cx;
    const py = event.clientY - rect.top - layoutCenter.cy;
    const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
    setTransform(prev => {
      const nextK = clamp(prev.k * factor, 0.55, 4.5);
      const ratio = nextK / prev.k;
      return {
        k: nextK,
        x: px - (px - prev.x) * ratio,
        y: py - (py - prev.y) * ratio,
      };
    });
    setHoverCard(null);
  };

  const handlePointerDown = event => {
    if (viewMode !== 'ring' || event.button !== 0) return;
    panRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: transform.x,
      originY: transform.y,
      dragging: false,
    };
  };

  const handlePointerMove = event => {
    const pan = panRef.current;
    if (!pan || pan.id !== event.pointerId) return;
    const dx = event.clientX - pan.startX;
    const dy = event.clientY - pan.startY;
    if (!pan.dragging && Math.hypot(dx, dy) > 4) {
      pan.dragging = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setHoverCard(null);
    }
    if (!pan.dragging) return;
    setTransform(prev => ({ ...prev, x: pan.originX + dx, y: pan.originY + dy }));
  };

  const handlePointerUp = event => {
    const pan = panRef.current;
    if (!pan || pan.id !== event.pointerId) return;
    if (pan.dragging) suppressClickUntil.current = performance.now() + 140;
    panRef.current = null;
  };

  const handleStageClick = event => {
    if (performance.now() < suppressClickUntil.current) return;
    if (event.target === event.currentTarget || event.target.dataset?.stage === 'true') {
      if (view.focus) onClearFocus?.();
    }
  };

  const showEdgePills = Boolean(settings?.showEdgeLabels !== false && activeTeamKey && !hoveredEdge && !playerCareerSteps && !routeSteps);
  const activeArcs = useMemo(() => {
    if (!activeTeamKey) return [];
    return ringGeo.arcs.filter(({ pipe }) => pipe.from === activeTeamKey || pipe.to === activeTeamKey);
  }, [ringGeo.arcs, activeTeamKey]);

  const effectiveScale = fitScale * transform.k;
  const maxPipeCount = useMemo(() => Math.max(1, ...ring.pipelines.map(p => p.count)), [ring.pipelines]);
  const reduceMotion = reducedMotion();

  if (viewMode === 'matrix') {
    return (
      <div className="network-canvas-wrap network-matrix-wrap" ref={wrapRef}>
        <TransferMatrix
          ring={ring}
          network={network}
          media={media}
          focusKey={focusedTeamKey}
          onPick={onPick}
        />
      </div>
    );
  }

  return (
    <div
      className="network-canvas-wrap network-ring-wrap"
      ref={wrapRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={handleStageClick}
    >
      <svg
        className="network-ring-svg"
        width={size.width}
        height={size.height}
        viewBox={`0 0 ${size.width} ${size.height}`}
        role="img"
        aria-label={`VCT transfer ring with ${ring.teams.length} teams and ${ring.transfers.length} transfers`}
        data-stage="true"
      >
        <defs>
          {/* Circular clip path shared across every team crest */}
          <clipPath id="ring-crest-clip">
            <circle cx="0" cy="0" r={ringGeo.nodeR - 1.5} />
          </clipPath>
          {/* Outer text paths for curved league sector headers */}
          {ringGeo.leagueArcs.map(arc => {
            const textR = ringGeo.R + ringGeo.nodeR + (ringGeo.useRadialLabels ? (settings?.labelStyle === 'full' ? 98 : 54) : 78);
            return (
              <path
                key={`lp-${arc.key}`}
                id={`league-arc-${arc.key}`}
                d={describeSectorArc(textR, arc.startAngle, arc.endAngle, arc.flipText)}
              />
            );
          })}
        </defs>

        <g transform={`translate(${(layoutCenter.cx + transform.x).toFixed(1)}, ${(layoutCenter.cy + transform.y).toFixed(1)}) scale(${effectiveScale.toFixed(4)})`}>
          {/* Subtle tactical orbital rings & crosshair guides (no cut-off watermark) */}
          <g className="ring-guides" aria-hidden="true" data-stage="true">
            <circle cx="0" cy="0" r={ringGeo.R} fill="none" stroke="rgba(255,255,255,0.055)" strokeWidth="1" />
            <circle cx="0" cy="0" r={ringGeo.R * 0.56} fill="none" stroke="rgba(255,255,255,0.032)" strokeWidth="1" strokeDasharray="3 7" />
            <line x1={-ringGeo.R * 0.14} y1="0" x2={ringGeo.R * 0.14} y2="0" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
            <line x1="0" y1={-ringGeo.R * 0.14} x2="0" y2={ringGeo.R * 0.14} stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
          </g>

          {/* League sector brackets & curved uppercase labels */}
          {ringGeo.leagueArcs.length > 1 && (
            <g className="ring-leagues" aria-hidden="true">
              {ringGeo.leagueArcs.map(arc => (
                <g key={arc.key} opacity={hasHighlight ? 0.45 : 0.92}>
                  <path
                    d={describeSectorArc(ringGeo.R, arc.startAngle, arc.endAngle, false)}
                    fill="none"
                    stroke={arc.color}
                    strokeOpacity="0.32"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <text className="ring-league-label" fill={arc.color}>
                    <textPath href={`#league-arc-${arc.key}`} startOffset="50%" textAnchor="middle">
                      {arc.label.toUpperCase()} · {arc.count}
                    </textPath>
                  </text>
                </g>
              ))}
            </g>
          )}

          {/* Layer 1: Directed transfer arcs */}
          <g className="ring-arcs">
            {ringGeo.arcs.map(({ pipe, d, arrowPoints }) => {
              const isEdgeHover = hoveredEdge?.key === pipe.key;
              const isIn = activeTeamKey && pipe.to === activeTeamKey;
              const isOut = activeTeamKey && pipe.from === activeTeamKey;
              const isSpotlightEdge = Boolean(
                spotlightTeams
                && spotlightTeams.has(pipe.from)
                && spotlightTeams.has(pipe.to)
                && (!spotlight?.teams || (spotlight.teams.includes(pipe.from) && spotlight.teams.includes(pipe.to))),
              );
              const isLit = isEdgeHover || isIn || isOut || isSpotlightEdge;

              // When tracing a player career or route, quiet background arcs further so step arcs lead
              const suppressed = Boolean(playerCareerSteps || routeSteps);
              let opacity;
              if (suppressed) {
                opacity = 0.05;
              } else if (hasHighlight) {
                opacity = isLit ? 0.94 : 0.055;
              } else {
                opacity = pipe.crossRegion ? 0.62 : (pipe.activeCount > 0 ? 0.36 : 0.2);
              }

              const fromLeague = network.nodes.get(pipe.from)?.league;
              const leagueStroke = network.leagues.get(fromLeague) ?? '#90baff';
              let stroke = pipe.crossRegion ? CROSS_COLOR : leagueStroke;
              if (isEdgeHover) stroke = '#ece8e1';
              else if (isIn) stroke = IN_COLOR;
              else if (isOut) stroke = OUT_COLOR;
              else if (isSpotlightEdge) stroke = pipe.crossRegion ? CROSS_COLOR : IN_COLOR;

              const baseW = 1.2 + (pipe.count / maxPipeCount) * 3.8;
              const strokeWidth = isLit ? Math.max(2.1, baseW + 0.8) : baseW;
              const showArrow = !suppressed && (isLit || pipe.justMovedCount > 0);

              return (
                <g key={pipe.key} className="ring-arc-group">
                  <path
                    d={d}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={strokeWidth}
                    strokeOpacity={opacity}
                    strokeLinecap="round"
                    className="ring-arc-path"
                  />
                  {showArrow && (
                    <polygon points={arrowPoints} fill={stroke} fillOpacity={Math.min(1, opacity + 0.06)} />
                  )}
                  {/* Timeline transfer pulse dot when a move occurs in the scrubbed month */}
                  {!reduceMotion && pipe.justMovedCount > 0 && !suppressed && (
                    <circle r="3.4" fill="#ece8e1" className="ring-pulse-dot">
                      <animateMotion dur="1.3s" repeatCount="indefinite" path={d} />
                    </circle>
                  )}
                  {/* Generous invisible hit area so users can hover any curve effortlessly */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14 / Math.max(0.7, effectiveScale)}
                    className="ring-arc-hit"
                    onMouseEnter={e => {
                      const rect = wrapRef.current?.getBoundingClientRect();
                      setHoveredEdge(pipe);
                      setHoveredTeam(null);
                      if (rect) {
                        setHoverCard({
                          kind: 'edge',
                          pipe,
                          x: e.clientX - rect.left,
                          y: e.clientY - rect.top,
                          width: size.width,
                          height: size.height,
                        });
                      }
                    }}
                    onMouseMove={e => {
                      const rect = wrapRef.current?.getBoundingClientRect();
                      if (!rect) return;
                      setHoverCard(prev => (prev?.kind === 'edge' && prev.pipe.key === pipe.key
                        ? { ...prev, x: e.clientX - rect.left, y: e.clientY - rect.top }
                        : prev));
                    }}
                    onMouseLeave={() => {
                      setHoveredEdge(null);
                      setHoverCard(null);
                    }}
                    onClick={e => {
                      e.stopPropagation();
                      if (performance.now() < suppressClickUntil.current) return;
                      if (pipe.transfers.length === 1) onPick(pipe.transfers[0].player);
                      else onPick(pipe.to);
                    }}
                  />
                </g>
              );
            })}
          </g>

          {/* Layer 1b: Player Career step arcs (when a player is focused) */}
          {playerCareerSteps && playerCareerSteps.moves.length > 0 && (
            <g className="ring-career-arcs">
              {playerCareerSteps.moves.map(seg => (
                <g key={`step-${seg.index}`}>
                  <path
                    d={seg.d}
                    fill="none"
                    stroke={seg.active ? IN_COLOR : CROSS_COLOR}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <polygon points={seg.arrowPoints} fill={seg.active ? IN_COLOR : CROSS_COLOR} />
                  <g transform={`translate(${seg.mid.x.toFixed(1)}, ${seg.mid.y.toFixed(1)})`}>
                    <circle r="9.5" fill="#0d0f17" stroke={seg.active ? IN_COLOR : CROSS_COLOR} strokeWidth="1.8" />
                    <text y="3.5" textAnchor="middle" fill="#ece8e1" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">
                      {seg.index}
                    </text>
                  </g>
                </g>
              ))}
            </g>
          )}

          {/* Layer 1c: Shortest-path route arcs */}
          {routeSteps && routeSteps.segments.length > 0 && (
            <g className="ring-route-arcs">
              {routeSteps.segments.map(seg => (
                <g key={`route-${seg.index}`}>
                  <path
                    d={seg.d}
                    fill="none"
                    stroke={CROSS_COLOR}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                  <polygon points={seg.arrowPoints} fill={CROSS_COLOR} />
                  {seg.via && (
                    <g transform={`translate(${seg.mid.x.toFixed(1)}, ${seg.mid.y.toFixed(1)})`}>
                      <rect
                        x={-(seg.via.length * 3.7 + 9)}
                        y="-10"
                        width={seg.via.length * 7.4 + 18}
                        height="20"
                        rx="10"
                        fill="#0d0f17"
                        stroke={CROSS_COLOR}
                        strokeWidth="1.2"
                      />
                      <text y="3.5" textAnchor="middle" fill="#ece8e1" fontSize="10.5" fontWeight="600">
                        {seg.via}
                      </text>
                    </g>
                  )}
                </g>
              ))}
            </g>
          )}

          {/* Layer 2: Compact player name callout pills along focused team's arcs (capped at 10 for clarity) */}
          {showEdgePills && activeArcs.length > 0 && activeArcs.length <= 10 && (
            <g className="ring-edge-pills" pointerEvents="none">
              {activeArcs.map(({ pipe, mid }) => {
                const isIn = pipe.to === activeTeamKey;
                const tone = isIn ? IN_COLOR : OUT_COLOR;
                const first = pipe.transfers[0]?.playerLabel ?? '';
                const label = pipe.count > 1 ? `${first} +${pipe.count - 1}` : first;
                const pillW = Math.max(46, label.length * 6.4 + 16);
                return (
                  <g key={`pill-${pipe.key}`} transform={`translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)})`}>
                    <rect
                      x={(-pillW / 2).toFixed(1)}
                      y="-9.5"
                      width={pillW.toFixed(1)}
                      height="19"
                      rx="9.5"
                      fill="#0d0f17"
                      fillOpacity="0.92"
                      stroke={tone}
                      strokeWidth="1.15"
                    />
                    <text y="3.5" textAnchor="middle" fill="#ece8e1" fontSize="10" fontWeight="600">
                      {label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Layer 3: Crisp solid Team Crest nodes + outward radial labels */}
          <g className="ring-nodes">
            {ring.teams.map(team => {
              const key = `team-${team.id}`;
              const pos = ringGeo.positions.get(key);
              const info = media.get(key);
              if (!pos || !info) return null;

              const isFocused = focusedTeamKey === key;
              const isHovered = hoveredTeam === key || externalTeamHover === key;
              const isConnected = !connectedTeamKeys || connectedTeamKeys.has(key);
              const nodeOpacity = isConnected ? 1 : 0.16;
              const backing = logoBackings.get(key) ?? '#171c29';
              const r = ringGeo.nodeR;
              const logoBox = r * 1.38;

              let strokeColor = info.accent;
              let strokeWidth = 2;
              if (isFocused) {
                strokeColor = '#ff4655';
                strokeWidth = 3;
              } else if (isHovered) {
                strokeColor = '#ece8e1';
                strokeWidth = 2.6;
              } else if (playerCareerSteps?.teamSet.has(key) || routeSteps?.teamSet.has(key)) {
                strokeColor = CROSS_COLOR;
                strokeWidth = 2.6;
              }

              // Label placement: strictly outside the ring perimeter so zero labels cross interior chords
              const labelText = settings?.labelStyle === 'full' ? team.label : (team.tag || team.label);
              const deg = (pos.angle * 180) / Math.PI;
              const cos = Math.cos(pos.angle);
              const sin = Math.sin(pos.angle);
              const leftHalf = cos < -0.02;

              let labelEl;
              if (ringGeo.useRadialLabels) {
                const rot = leftHalf ? deg + 180 : deg;
                const dist = r + 9;
                const lx = dist * cos;
                const ly = dist * sin;
                labelEl = (
                  <text
                    transform={`translate(${lx.toFixed(1)}, ${ly.toFixed(1)}) rotate(${rot.toFixed(1)})`}
                    textAnchor={leftHalf ? 'end' : 'start'}
                    dominantBaseline="central"
                    className={`ring-node-label${isFocused || isHovered ? ' is-strong' : ''}`}
                    fontSize={isFocused || isHovered ? '11.5' : '10.5'}
                  >
                    {labelText}
                  </text>
                );
              } else {
                const dist = r + 14;
                const lx = dist * cos;
                const ly = dist * sin;
                const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
                const dy = Math.abs(cos) < 0.2 ? (sin < 0 ? -4 : 11) : 4;
                labelEl = (
                  <text
                    x={lx.toFixed(1)}
                    y={(ly + dy).toFixed(1)}
                    textAnchor={anchor}
                    className={`ring-node-label${isFocused || isHovered ? ' is-strong' : ''}`}
                    fontSize={isFocused || isHovered ? '13' : '12'}
                  >
                    {labelText}
                  </text>
                );
              }

              return (
                <g
                  key={key}
                  transform={`translate(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)})`}
                  opacity={nodeOpacity}
                  className={`ring-node${isFocused ? ' is-focused' : ''}${isHovered ? ' is-hovered' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${team.label} (${regionLabel(team.league)})`}
                  onMouseEnter={e => {
                    const rect = wrapRef.current?.getBoundingClientRect();
                    setHoveredTeam(key);
                    setHoveredEdge(null);
                    if (rect) {
                      setHoverCard({
                        kind: 'team',
                        key,
                        backing,
                        x: e.clientX - rect.left,
                        y: e.clientY - rect.top,
                        width: size.width,
                        height: size.height,
                      });
                    }
                  }}
                  onMouseLeave={() => {
                    setHoveredTeam(null);
                    setHoverCard(null);
                  }}
                  onClick={e => {
                    e.stopPropagation();
                    if (performance.now() < suppressClickUntil.current) return;
                    onPick(key);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onPick(key);
                    }
                  }}
                >
                  {/* Solid dark halo cuts off any background rings/arcs cleanly */}
                  <circle r={r + 3.5} fill="#0d0f17" />
                  {/* Solid contrast disc behind crest — zero translucent double-LOD bleed */}
                  <circle r={r} fill={backing} />
                  {info.src ? (
                    <image
                      href={info.src}
                      x={(-logoBox / 2).toFixed(1)}
                      y={(-logoBox / 2).toFixed(1)}
                      width={logoBox.toFixed(1)}
                      height={logoBox.toFixed(1)}
                      preserveAspectRatio="xMidYMid meet"
                      clipPath="url(#ring-crest-clip)"
                    />
                  ) : (
                    <text
                      y="0.5"
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#ece8e1"
                      fontSize={Math.max(8, Math.round(r * 0.62))}
                      fontWeight="700"
                      fontFamily="var(--font-display)"
                    >
                      {info.monogram}
                    </text>
                  )}
                  <circle
                    r={r}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={strokeWidth}
                  />
                  {labelEl}
                </g>
              );
            })}
          </g>
        </g>
      </svg>

      {/* Compact directional flow key anchored bottom-left */}
      {!focusedPlayerKey && (
        <div className="network-flow-key" aria-hidden="true">
          <span><i style={{ background: IN_COLOR }} />Incoming</span>
          <span><i style={{ background: OUT_COLOR }} />Outgoing</span>
          <span><i style={{ background: CROSS_COLOR }} />Cross-region</span>
          <span className="network-flow-key-hint"><IconArrowsExchange size={13} />Hover arc for players</span>
        </div>
      )}

      {/* Floating chronological career strip when a player is focused */}
      {focusedPlayerKey && (
        <PlayerCareerStrip
          playerKey={focusedPlayerKey}
          network={network}
          media={media}
          onPickTeam={onPick}
          onClear={() => onClearFocus?.()}
        />
      )}

      <HoverCard hover={hoverCard} network={network} media={media} ring={ring} />
    </div>
  );
}
