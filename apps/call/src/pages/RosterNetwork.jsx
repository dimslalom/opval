import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUpRight,
  IconChevronRight,
  IconFocusCentered,
  IconMinus,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlus,
  IconSearch,
  IconX,
} from '@tabler/icons-react';
import RosterNetworkCanvas from '../components/RosterNetworkCanvas';
import RosterSource from '../components/RosterSource';
import GlassSegment from '../components/home/GlassSegment';
import { useGlass } from '../lib/glass';
import { buildMediaMap } from '../lib/graphMedia';
import { personPath, teamPath, useRoster } from '../lib/roster';
import {
  buildTransferRing, createNetwork, filterNetwork, findStories, isMonth,
  monthLabel, otherEnd, pathEdges, regionLabel, resolveNodeKey, shortestPath,
} from '../lib/rosterNetwork';
import { rosterDay } from '../lib/time';
import '../styles/roster-network.css';

const STORY_LABEL = { travelled: 'Most teams', pair: 'Top pipeline', cross: 'Cross-region', fresh: 'This month' };

const PAGE_SIZE = 20;
const fold = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const monthAt = (months, seconds) => Math.max(0, months.indexOf(new Date(seconds * 1000).toISOString().slice(0, 7)));
const dot = color => <span className="network-dot" style={{ '--dot': color }} aria-hidden="true" />;

function NodeAvatar({ info, size = 'sm' }) {
  if (!info) return null;
  return (
    <span
      className={`network-avatar network-avatar-${info.kind} network-avatar-${size}`}
      style={{ '--ring': info.accent || info.ringColor, '--accent': info.accent }}
      aria-hidden="true"
    >
      {info.src ? <img src={info.src} alt="" loading="lazy" /> : <b>{info.monogram}</b>}
    </span>
  );
}

function Directory({ query, matches, media, visible, ring, onPick, onHover }) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  return <div className="network-directory">
    <div className="network-list-title">
      <h2>{query ? 'Search results' : 'Directory'}</h2>
      <span>{matches.length}</span>
    </div>
    {matches.length ? <>
      <ul className="network-entries" onMouseLeave={() => onHover(null)}>
        {matches.slice(0, limit).map(([key, node]) => {
          const info = media.get(key);
          const stat = node.type === 'team' ? ring.teamStats.get(key) : null;
          const count = node.type === 'team'
            ? (stat?.degree ?? 0)
            : (visible.adjacency.get(key)?.length ?? 0);
          return <li key={key}>
            <button
              type="button"
              onClick={() => onPick(key)}
              onMouseEnter={() => onHover(key)}
              onFocus={() => onHover(key)}
              onBlur={() => onHover(null)}
            >
              <NodeAvatar info={info} size="sm" />
              <span className="network-entry-text">
                <strong>{node.label}</strong>
                <small>
                  {node.type === 'team'
                    ? `${regionLabel(node.league)}${node.tag ? ` · ${node.tag}` : ''}`
                    : (info?.latestTeamTag || info?.latestTeamName || 'Player')}
                </small>
              </span>
              <span className="network-entry-count" aria-label={`${count} ${node.type === 'team' ? 'transfers' : 'teams'}`}>{count}</span>
            </button>
          </li>;
        })}
      </ul>
      {matches.length > limit && (
        <button type="button" className="network-text-button" onClick={() => setLimit(n => n + PAGE_SIZE)}>
          Show more ({matches.length - limit} left)
        </button>
      )}
    </> : <p className="network-empty">{query ? 'No matches in these filters.' : 'No players or teams in these filters.'}</p>}
  </div>;
}

function TeamTransfersList({ stat, nodes, media, onPick, onHover }) {
  const incoming = stat?.incoming ?? [];
  const outgoing = stat?.outgoing ?? [];
  if (!incoming.length && !outgoing.length) {
    return <p className="network-empty">No transfers between tracked teams in these filters.</p>;
  }
  const renderRow = (move, dir) => {
    const partnerKey = dir === 'in' ? move.from : move.to;
    const partner = nodes.get(partnerKey);
    const playerInfo = media.get(move.player);
    return (
      <li key={move.id} className="network-transfer-row">
        <button
          type="button"
          onClick={() => onPick(move.player)}
          onMouseEnter={() => onHover(partnerKey)}
          onFocus={() => onHover(partnerKey)}
          onBlur={() => onHover(null)}
        >
          <NodeAvatar info={playerInfo} size="sm" />
          <span className="network-entry-text">
            <strong>{move.playerLabel}</strong>
            <small>{rosterDay(move.movedAt)}{move.active ? ' · Active' : ''}</small>
          </span>
          <span className={`network-dir-pill is-${dir}`}>
            {dir === 'in' ? <>{partner?.tag || partner?.label} <IconArrowRight size={11} aria-hidden="true" /></> : <><IconArrowRight size={11} aria-hidden="true" /> {partner?.tag || partner?.label}</>}
          </span>
        </button>
      </li>
    );
  };
  return (
    <div className="network-transfer-groups" onMouseLeave={() => onHover(null)}>
      {incoming.length > 0 && (
        <>
          <div className="network-list-title">
            <h3 className="is-in">Incoming</h3>
            <span>{incoming.length}</span>
          </div>
          <ul className="network-entries">{incoming.map(m => renderRow(m, 'in'))}</ul>
        </>
      )}
      {outgoing.length > 0 && (
        <>
          <div className="network-list-title">
            <h3 className="is-out">Outgoing</h3>
            <span>{outgoing.length}</span>
          </div>
          <ul className="network-entries">{outgoing.map(m => renderRow(m, 'out'))}</ul>
        </>
      )}
    </div>
  );
}

function Connections({ node, focus, edges, nodes, media, sources, months, leagues, ring, onPick, onHover, onRoute }) {
  const info = media.get(focus);
  const isTeam = node.type === 'team';
  const stat = isTeam ? ring.teamStats.get(focus) : null;
  const [tab, setTab] = useState('transfers');

  const sortedEdges = useMemo(
    () => [...edges].sort((a, b) => Number(b.latest) - Number(a.latest) || nodes.get(otherEnd(a, focus)).label.localeCompare(nodes.get(otherEnd(b, focus)).label)),
    [edges, nodes, focus],
  );

  return <>
    <div className="network-profile">
      <div className="network-profile-head">
        <NodeAvatar info={info} size="lg" />
        <div className="network-profile-title">
          <h2>{node.label}</h2>
          <p>
            {isTeam
              ? <span className="network-league-pill" style={{ '--dot': info?.ringColor }}>{regionLabel(node.league)}</span>
              : (info?.latestTeamName ? `Latest: ${info.latestTeamName}` : 'Tracked player')}
          </p>
          {isTeam && node.aliases?.length > 0 && (
            <p className="network-profile-aliases">Also listed as {node.aliases.join(', ')}</p>
          )}
        </div>
      </div>
      <div className="network-profile-actions">
        <Link className="network-profile-link secondary" to={isTeam ? teamPath(node) : personPath(node)}>
          {isTeam ? 'Team page' : 'Player page'}
          <IconArrowUpRight size={14} aria-hidden="true" />
        </Link>
        <button type="button" className="network-text-button" onClick={onRoute}>Find route…</button>
      </div>
    </div>

    {isTeam && (
      <div className="network-inspector-tabs" role="tablist" aria-label="Team details">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'transfers'}
          className={tab === 'transfers' ? 'is-active' : undefined}
          onClick={() => setTab('transfers')}
        >
          Transfers <b>{(stat?.incoming.length ?? 0) + (stat?.outgoing.length ?? 0)}</b>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'roster'}
          className={tab === 'roster' ? 'is-active' : undefined}
          onClick={() => setTab('roster')}
        >
          All players <b>{sortedEdges.length}</b>
        </button>
      </div>
    )}

    {isTeam && tab === 'transfers' ? (
      <TeamTransfersList stat={stat} nodes={nodes} media={media} onPick={onPick} onHover={onHover} />
    ) : (
      <>
        {!isTeam && (
          <div className="network-list-title">
            <h3>Teams</h3>
            <span>{sortedEdges.length}</span>
          </div>
        )}
        {sortedEdges.length ? <ul className="network-stints" onMouseLeave={() => onHover(null)}>
          {sortedEdges.map(edge => {
            const other = otherEnd(edge, focus);
            const related = nodes.get(other);
            const relatedInfo = media.get(other);
            const total = months.length || 1;
            const spans = edge.stints.map(stint => [monthAt(months, stint.firstSeenAt), monthAt(months, stint.lastSeenAt), stint]);
            const from = Math.min(...spans.map(span => span[0]));
            const to = Math.max(...spans.map(span => span[1]));
            return <li key={edge.key}>
              <details>
                <summary
                  onMouseEnter={() => onHover(other)}
                  onFocus={() => onHover(other)}
                  onBlur={() => onHover(null)}
                >
                  <NodeAvatar info={relatedInfo} size="sm" />
                  <span className="network-stint-name">{related.label}</span>
                  {edge.latest && <small className="network-latest-pill">Latest</small>}
                  <IconChevronRight size={14} aria-hidden="true" />
                  <span
                    className="network-span"
                    role="img"
                    aria-label={from === to ? `Listed ${monthLabel(months[from])}` : `Listed ${monthLabel(months[from])} – ${monthLabel(months[to])}`}
                    style={{ '--seg': leagues.get(nodes.get(edge.team).league) }}
                  >
                    {spans.map(([a, b, stint]) => <i
                      key={stint.id}
                      className={stint.latest ? 'is-latest' : undefined}
                      style={{ left: `${a / total * 100}%`, width: `${(b - a + 1) / total * 100}%` }}
                    />)}
                  </span>
                </summary>
                <ul>
                  {[...edge.stints].sort((a, b) => b.firstSeenAt - a.firstSeenAt).map(stint => {
                    const source = sources.find(item => item.id === stint.sourceId);
                    return <li key={stint.id}>
                      <span>{stint.firstSeenAt === stint.lastSeenAt
                        ? `Listed ${rosterDay(stint.firstSeenAt)}`
                        : `Listed ${rosterDay(stint.firstSeenAt)} – ${rosterDay(stint.lastSeenAt)}`}</span>
                      {(stint.archiveUrl || source?.url) && <a href={stint.archiveUrl ?? source.url} target="_blank" rel="noreferrer">
                        {stint.archiveUrl ? 'Archive capture' : source.name} <IconArrowUpRight size={12} aria-hidden="true" />
                      </a>}
                    </li>;
                  })}
                </ul>
                <button type="button" className="network-text-button" onClick={() => onPick(other)}>
                  Focus on {related.label}
                </button>
              </details>
            </li>;
          })}
        </ul> : <p className="network-empty">No connections match these filters.</p>}
      </>
    )}
  </>;
}

function RouteView({ route, nodes, media, onFocus, onClear }) {
  const steps = route.path.length - 1;
  return <>
    <div className="network-list-title">
      <h2>Route</h2>
      <span>{steps} {steps === 1 ? 'step' : 'steps'}</span>
    </div>
    <ol className="network-route">
      {route.path.map(key => <li key={key}>
        <button type="button" onClick={() => onFocus(key)}>
          <NodeAvatar info={media.get(key)} size="sm" />
          <span className="network-entry-text">
            <strong>{nodes.get(key).label}</strong>
            <small>{nodes.get(key).type === 'team' ? 'Team' : 'Player'}</small>
          </span>
        </button>
      </li>)}
    </ol>
    <button type="button" className="network-text-button" onClick={onClear}>Clear route</button>
  </>;
}

function Timeline({ network, period, onChange }) {
  const { months, activity } = network;
  const [playing, setPlaying] = useState(false);
  const index = months.indexOf(period);
  const max = Math.max(...activity, 1);
  const step = useEffectEvent(() => {
    if (index + 1 >= months.length) setPlaying(false);
    else onChange(months[index + 1]);
  });
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => step(), 700);
    return () => clearInterval(timer);
  }, [playing]);
  if (months.length < 2) return null;

  const label = isMonth(period) ? monthLabel(period) : period === 'latest' ? 'Latest' : period || 'All time';
  const choose = value => {
    setPlaying(false);
    onChange(value);
  };
  const segVal = period === 'latest' ? 'latest' : period === '' ? 'all' : '';
  return <div className="network-timeline" role="group" aria-label="Roster timeline">
    <div className="network-timeline-bar">
      <GlassSegment value={segVal} role="group" label="Roster history" className="hp-gseg-graph">
        <button type="button" className={`hud-tab${period === '' ? ' on' : ''}`} aria-pressed={period === ''} onClick={() => choose('')}>All</button>
        <button type="button" className={`hud-tab${period === 'latest' ? ' on' : ''}`} aria-pressed={period === 'latest'} onClick={() => choose('latest')}>Latest</button>
      </GlassSegment>
      <button
        type="button"
        className="network-play"
        aria-label={playing ? 'Pause timeline' : 'Play timeline'}
        onClick={() => {
          if (!playing && (index < 0 || index === months.length - 1)) onChange(months[0]);
          setPlaying(on => !on);
        }}
      >
        {playing ? <IconPlayerPause size={15} aria-hidden="true" /> : <IconPlayerPlay size={15} aria-hidden="true" />}
      </button>
      <span className="network-timeline-label" aria-live="polite">{label}</span>
    </div>
    <div className="network-timeline-track">
      <div className="network-histogram" aria-hidden="true">
        {activity.map((count, i) => <i key={months[i]} className={index < 0 || i <= index ? 'is-on' : undefined}
          style={{ height: `${Math.max(count / max * 100, 4)}%` }} />)}
      </div>
      <input
        type="range"
        min="0"
        max={months.length - 1}
        step="1"
        value={index < 0 ? months.length - 1 : index}
        aria-label="Roster month"
        aria-valuetext={label}
        onChange={event => choose(months[Number(event.target.value)])}
      />
    </div>
  </div>;
}

function DisplaySettings({ open, settings, onChange, onClose }) {
  if (!open) return null;
  return (
    <div className="network-settings" role="dialog" aria-label="Graph display settings">
      <div className="network-settings-head">
        <h3>Display</h3>
        <button type="button" className="network-settings-close" aria-label="Close display settings" onClick={onClose}>
          <IconX size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="network-settings-group">
        <span className="network-settings-label">Team labels</span>
        <GlassSegment value={settings.labelStyle} role="group" label="Team label style" className="hp-gseg-graph">
          {[
            ['tag', 'Tags'],
            ['full', 'Full names'],
          ].map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              className={`hud-tab${settings.labelStyle === mode ? ' on' : ''}`}
              aria-pressed={settings.labelStyle === mode}
              onClick={() => onChange({ ...settings, labelStyle: mode })}
            >
              {label}
            </button>
          ))}
        </GlassSegment>
      </div>
      <label className="network-toggle">
        <span>
          <strong>Cross-region only</strong>
          <small>Isolate international imports</small>
        </span>
        <input
          type="checkbox"
          checked={settings.crossRegionOnly}
          onChange={event => onChange({ ...settings, crossRegionOnly: event.target.checked })}
        />
      </label>
      <label className="network-toggle">
        <span>
          <strong>Player labels on arcs</strong>
          <small>Show player chips when a team is focused</small>
        </span>
        <input
          type="checkbox"
          checked={settings.showEdgeLabels}
          onChange={event => onChange({ ...settings, showEdgeLabels: event.target.checked })}
        />
      </label>
    </div>
  );
}

function Explorer({ data }) {
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const [hoveredKey, setHoveredKey] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewMode, setViewMode] = useState('ring');
  const [settings, setSettings] = useState({
    labelStyle: 'tag',
    crossRegionOnly: false,
    showEdgeLabels: true,
  });

  const network = useMemo(() => createNetwork(data), [data]);
  const media = useMemo(() => buildMediaMap(network), [network]);
  const league = network.leagues.has(params.get('league')) ? params.get('league') : '';
  const requested = params.get('period');
  const period = requested === 'latest' || network.years.includes(Number(requested)) || network.months.includes(requested) ? requested : '';
  const rawFocus = params.get('focus');
  const focus = resolveNodeKey(network, rawFocus);
  const selected = network.nodes.get(focus);
  const [inspectorOpen, setInspectorOpen] = useState(Boolean(selected));
  const [history, setHistory] = useState([]);
  const [spotlight, setSpotlight] = useState(null);
  const [route, setRoute] = useState(null);
  const canvas = useRef(null);
  const hudRef = useRef(null);
  const searchInput = useRef(null);
  useGlass(hudRef, { bezel: 22, scale: 42, blur: 1.8, chroma: 0.24, saturate: 1.7 });

  const visible = useMemo(() => filterNetwork(network, { league, period }), [network, league, period]);
  const view = useMemo(() => ({
    focus: selected ? focus : null,
    period,
    league,
    adjacency: visible.adjacency,
    nodes: new Set(visible.adjacency.keys()),
    edges: new Map(visible.edges.map(edge => [edge.key, edge])),
  }), [selected, focus, visible, period, league]);

  const ring = useMemo(
    () => buildTransferRing(network, view, { league, period, crossRegionOnly: settings.crossRegionOnly }),
    [network, view, league, period, settings.crossRegionOnly],
  );

  const counts = useMemo(() => {
    let players = 0;
    for (const key of view.nodes) if (network.nodes.get(key)?.type === 'player') players++;
    return { teams: ring.teams.length, transfers: ring.transfers.length, players };
  }, [network, view.nodes, ring]);

  const directory = useMemo(() => [...visible.adjacency.keys()].map(key => [key, network.nodes.get(key)])
    .sort(([, a], [, b]) => Number(b.type === 'team') - Number(a.type === 'team') || a.label.localeCompare(b.label)), [network, visible]);
  const q = fold(query.trim());
  const matches = useMemo(() => (q
    ? directory.filter(([, node]) => fold(`${node.label} ${node.tag ?? ''} ${(node.aliases ?? []).join(' ')}`).includes(q))
      .sort(([, a], [, b]) => Number(fold(b.label) === q || fold(b.tag ?? '') === q) - Number(fold(a.label) === q || fold(a.tag ?? '') === q))
    : directory), [directory, q]);
  const sources = data.sources;
  const stories = useMemo(() => findStories(network), [network]);
  const trail = useMemo(() => {
    const seen = new Set(view.focus ? [view.focus] : []);
    const past = [];
    for (const entry of [...history].reverse()) {
      if (past.length < 4 && entry.focus && network.nodes.has(entry.focus) && !seen.has(entry.focus)) {
        seen.add(entry.focus);
        past.push(entry.focus);
      }
    }
    return [...past.reverse(), ...(view.focus ? [view.focus] : [])];
  }, [history, view.focus, network]);

  function update(change, replace = false) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace, preventScrollReset: true });
  }

  function clearSpotlight() {
    setSpotlight(null);
    setRoute(null);
  }

  function clearFocus() {
    setHistory([]);
    clearSpotlight();
    update({ focus: null, depth: null });
  }

  function open(key) {
    const resolved = resolveNodeKey(network, key);
    setSpotlight(null);
    setSettingsOpen(false);
    setInspectorOpen(true);
    if (resolved === view.focus) return;
    checkpoint();
    update({ focus: resolved, depth: null });
  }

  function connect(key) {
    const resolved = resolveNodeKey(network, key);
    if (resolved === route.from) return;
    setInspectorOpen(true);
    const path = shortestPath(visible.adjacency, route.from, resolved);
    if (!path) {
      setSpotlight(null);
      setRoute({ from: route.from, miss: true });
      return;
    }
    if (view.focus) {
      checkpoint();
      update({ focus: null, depth: null });
    }
    setRoute({ from: route.from, path });
    setSpotlight({
      nodes: new Set(path),
      edges: pathEdges(path),
      label: `${network.nodes.get(path[0]).label} to ${network.nodes.get(resolved).label}`,
    });
  }

  function pick(key) {
    setQuery('');
    setHoveredKey(null);
    if (route) connect(key);
    else open(key);
  }

  function startRoute() {
    setRoute({ from: focus });
    setSpotlight(null);
    setQuery('');
    setInspectorOpen(true);
    requestAnimationFrame(() => searchInput.current?.focus());
  }

  function tell(story) {
    if (spotlight?.story === story.id) {
      setSpotlight(null);
      return;
    }
    setRoute(null);
    setHistory([]);
    if (story.focusPlayer) {
      setSpotlight(null);
      setInspectorOpen(true);
      update({ focus: story.focusPlayer, depth: null, league: '', period: story.period ?? '' }, true);
      return;
    }
    update({ focus: null, depth: null, league: '', period: story.period ?? '' }, true);
    setSpotlight({
      nodes: story.nodes,
      edges: story.edges,
      teams: story.teams,
      label: story.title,
      story: story.id,
    });
  }

  function checkpoint() {
    const entry = { focus: view.focus, inspectorOpen };
    setHistory(entries => [...entries.slice(-49), entry]);
  }

  function back() {
    const previous = history.at(-1);
    if (!previous && !selected) return false;
    const target = previous ?? { focus: null, inspectorOpen: false };
    setHistory(history.slice(0, -1));
    clearSpotlight();
    setQuery('');
    setHoveredKey(null);
    setInspectorOpen(target.inspectorOpen);
    if (target.focus !== view.focus) {
      update({ focus: target.focus, depth: null }, true);
    }
    return true;
  }

  const handleKeydown = useEffectEvent(event => {
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    const tag = event.target?.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable;

    if (event.key === 'Escape') {
      if (spotlight || route) {
        clearSpotlight();
        event.preventDefault();
        return;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        event.preventDefault();
        return;
      }
      if (back()) event.preventDefault();
      return;
    }

    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      setSettingsOpen(false);
      setInspectorOpen(true);
      requestAnimationFrame(() => searchInput.current?.focus());
      return;
    }

    if (typing) return;

    if (event.key === '/') {
      event.preventDefault();
      setSettingsOpen(false);
      setInspectorOpen(true);
      requestAnimationFrame(() => searchInput.current?.focus());
    } else if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      canvas.current?.zoomIn();
    } else if (event.key === '-') {
      event.preventDefault();
      canvas.current?.zoomOut();
    } else if (event.key === '0' || event.key.toLowerCase() === 'f') {
      event.preventDefault();
      canvas.current?.fit();
    }
  });

  useEffect(() => {
    const listener = event => handleKeydown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return <>
    <div ref={hudRef} className="network-hud" role="region" data-panel={inspectorOpen || settingsOpen} aria-label="Graph controls">
      <div className="network-hud-scroll">
        <div className="network-toolbar">
          {(history.length > 0 || selected) && <button type="button" className="network-back" onClick={back}
            title="Previous graph view (Esc)" aria-keyshortcuts="Escape">
            <IconArrowLeft size={17} aria-hidden="true" /> Back
          </button>}
          <button type="button" className="network-search-toggle" aria-expanded={inspectorOpen}
            aria-controls="network-inspector" onClick={() => {
              if (!inspectorOpen) setSettingsOpen(false);
              setInspectorOpen(!inspectorOpen);
            }}
            title="Search & explore (/ or Cmd+K)">
            {inspectorOpen ? <IconX size={17} aria-hidden="true" /> : <IconSearch size={17} aria-hidden="true" />}
            {inspectorOpen ? 'Close' : 'Explore'}
          </button>
        </div>

        <div className="network-controls">
          <div className="network-mode-row">
            <GlassSegment value={viewMode} role="group" label="Visualization mode" className="hp-gseg-graph network-mode-seg">
              <button type="button" className={`hud-tab${viewMode === 'ring' ? ' on' : ''}`} aria-pressed={viewMode === 'ring'} onClick={() => setViewMode('ring')}>Ring</button>
              <button type="button" className={`hud-tab${viewMode === 'matrix' ? ' on' : ''}`} aria-pressed={viewMode === 'matrix'} onClick={() => setViewMode('matrix')}>Matrix</button>
            </GlassSegment>
            <div className="network-tools" role="group" aria-label="Graph camera">
              {viewMode === 'ring' && <>
                <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => canvas.current?.zoomIn()}><IconPlus size={16} aria-hidden="true" /></button>
                <button type="button" aria-label="Zoom out" title="Zoom out (-)" onClick={() => canvas.current?.zoomOut()}><IconMinus size={16} aria-hidden="true" /></button>
                <button type="button" aria-label="Fit graph" title="Fit graph (F)" onClick={() => canvas.current?.fit()}><IconFocusCentered size={16} aria-hidden="true" /></button>
              </>}
              <button type="button" aria-label="Graph display settings" title="Display settings" aria-expanded={settingsOpen} onClick={() => {
                if (!settingsOpen) setInspectorOpen(false);
                setSettingsOpen(!settingsOpen);
              }}><IconAdjustmentsHorizontal size={16} aria-hidden="true" /></button>
            </div>
          </div>

          {trail.length > 1 && <nav className="network-trail" aria-label="Recently visited">
            <ol>
              {trail.map((key, i) => <li key={key}>
                <button type="button" aria-current={i === trail.length - 1 ? 'true' : undefined} onClick={() => pick(key)}>
                  {network.nodes.get(key).label}
                </button>
              </li>)}
            </ol>
          </nav>}

          {selected && (
            <div className="network-extent">
              <button type="button" className="network-clear" onClick={clearFocus}>
                <IconX size={15} aria-hidden="true" /> Clear focus
              </button>
            </div>
          )}

          <Timeline network={network} period={period} onChange={value => update({ period: value }, true)} />

          {network.leagues.size > 0 && <ul className="network-legend" aria-label="Filter by league">
            {[...network.leagues].map(([key, color]) => {
              const active = league === key;
              const dimmed = Boolean(league && !active);
              return <li key={key}>
                <button
                  type="button"
                  className={`network-legend-btn${active ? ' is-active' : ''}${dimmed ? ' is-dim' : ''}`}
                  style={{ '--dot': color }}
                  aria-pressed={active}
                  title={active ? 'Show all leagues' : `Filter to ${regionLabel(key)}`}
                  onClick={() => {
                    setHistory([]);
                    if (settings.crossRegionOnly && !active) {
                      setSettings(s => ({ ...s, crossRegionOnly: false }));
                    }
                    update({ league: active ? '' : key }, true);
                  }}
                >
                  {dot(color)}{regionLabel(key)}
                </button>
              </li>;
            })}
          </ul>}

          {spotlight && <div className="network-chip">
            <span>{spotlight.label}</span>
            <button type="button" aria-label="Clear spotlight" onClick={clearSpotlight}>
              <IconX size={14} aria-hidden="true" />
            </button>
          </div>}

          {!selected && stories.length > 0 && <section className="network-highlights" aria-labelledby="network-highlights-title">
            <h2 id="network-highlights-title">Highlights</h2>
            <ul className="network-stories">
              {stories.map(story => <li key={story.id}>
                <button type="button" className="network-story" aria-pressed={spotlight?.story === story.id} onClick={() => tell(story)}>
                  <span>{STORY_LABEL[story.id] ?? story.kicker}</span>
                  <strong>{story.title}</strong>
                  <small>{story.detail}</small>
                </button>
              </li>)}
            </ul>
          </section>}

          <footer className="network-foot">
            <div className="network-counts" aria-live="polite">
              <span><b>{counts.teams}</b> teams</span>
              <span><b>{counts.transfers}</b> transfers</span>
              <span><b>{counts.players}</b> players</span>
            </div>
            <details className="network-source">
              <summary>Sources</summary>
              <div>
                <RosterSource sources={sources} now={data.generatedAt} />
                <Link to="/legal">Legal</Link>
              </div>
            </details>
          </footer>
        </div>

        <DisplaySettings
          open={settingsOpen}
          settings={settings}
          onChange={next => {
            if (next.crossRegionOnly && league) update({ league: '' }, true);
            setSettings(next);
          }}
          onClose={() => setSettingsOpen(false)}
        />

        <aside id="network-inspector" className="network-inspector" aria-label="Explore roster connections" hidden={!inspectorOpen}>
          <form className="network-search" role="search" onSubmit={event => {
            event.preventDefault();
            if (q && matches.length) pick(matches[0][0]);
          }}>
            <IconSearch size={17} aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              aria-label="Search players or teams"
              placeholder="Find a player or team..."
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
            {!query && <kbd className="network-kbd" aria-hidden="true">/</kbd>}
          </form>
          <div className="network-inspector-body" key={q ? 'search' : route ? 'route' : focus ?? 'directory'}>
            {route?.path && !q && <RouteView
              route={route}
              nodes={network.nodes}
              media={media}
              onFocus={key => {
                setRoute(null);
                open(key);
              }}
              onClear={clearSpotlight}
            />}
            {route && (!route.path || q) && <p className="network-hint">
              Route from {network.nodes.get(route.from).label}
            </p>}
            {route?.miss && <p className="network-empty" role="status">No route in these filters.</p>}
            {!route && selected && !q
              ? <Connections
                node={selected}
                focus={focus}
                edges={visible.adjacency.get(focus) ?? []}
                nodes={network.nodes}
                media={media}
                sources={sources}
                months={network.months}
                leagues={network.leagues}
                ring={ring}
                onPick={pick}
                onHover={setHoveredKey}
                onRoute={startRoute}
              />
              : (!route?.path || q) && <Directory
                key={q}
                query={q}
                matches={matches}
                media={media}
                visible={visible}
                ring={ring}
                onPick={pick}
                onHover={setHoveredKey}
              />}
          </div>
        </aside>
      </div>
    </div>

    <div className="network-map">
      <RosterNetworkCanvas
        ref={canvas}
        network={network}
        view={view}
        onPick={pick}
        onClearFocus={clearFocus}
        externalHover={hoveredKey}
        spotlight={spotlight}
        route={route}
        settings={settings}
        viewMode={viewMode}
      />
      {view.nodes.size === 0 && <p className="network-message">No connections match these filters.</p>}
    </div>
  </>;
}

export default function RosterNetwork() {
  const { data, error } = useRoster('/api/roster/v2/graph');
  return <main className="network-page">
    <h1 className="sr">Roster Transfer Graph</h1>
    {error && <p className="error" role="alert">{error}</p>}
    {!data && !error && <p className="loading" role="status">Loading roster history</p>}
    {data && <Explorer data={data} />}
  </main>;
}
