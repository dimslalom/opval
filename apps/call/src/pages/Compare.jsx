import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IconArrowsLeftRight, IconCalendar, IconHistory, IconSearch, IconUser, IconUsers, IconX } from '@tabler/icons-react';
import { Crest } from '../components/Face';
import PersonPhoto from '../components/PersonPhoto';
import GlassSegment from '../components/home/GlassSegment';
import { DAY, endOf, isoDay, isoOf, personPath, teamPath, title, useRoster, validIso } from '../lib/roster';
import { rosterDay } from '../lib/time';
import {
  formatTenure,
  playerConnections,
  playerSuggestions,
  rosterSummary,
  shortContract,
  teamConnections,
  teamSuggestions,
} from '../lib/compare';

const listed = m => m.presence === 'present' || m.presence === 'possible';

function useFeedCompare(path) {
  const [state, setState] = useState({ path: null, data: null });
  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    fetch(path, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(data => setState({ path, data }), e => { if (e.name !== 'AbortError') setState({ path, data: null }); });
    return () => controller.abort();
  }, [path]);
  return { data: state.path === path ? state.data : null, loading: Boolean(path) && state.path !== path };
}

function useCompareTeamSide(name, params, today, enabled) {
  const id = enabled ? params.get(name) : null;
  const on = validIso(params.get(`${name}d`)) ?? today;
  const { data, error } = useRoster(id ? `/api/roster/v2/teams/${encodeURIComponent(id)}${on === today ? '' : `?at=${endOf(on)}`}` : null);
  return { id, on, error, shown: data && String(data.team.id) === id ? data : null };
}

function useComparePlayerSide(name, params, enabled) {
  const id = enabled ? params.get(name) : null;
  const { data, error } = useRoster(id ? `/api/roster/v2/people/${encodeURIComponent(id)}` : null);
  return { id, error, shown: data && String(data.person.id) === id ? data : null };
}

function TeamPickerInput({ placeholder, ariaLabel, teams, selected, onPick, onClear, autoFocus = false }) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return [];
    return teams
      .filter(t => `${t.name} ${t.tag ?? ''} ${t.league ?? ''}`.toLowerCase().includes(q))
      .slice(0, 7);
  }, [q, teams]);

  if (selected && !focused) {
    return (
      <div className="cmp-slot cmp-slot-picked">
        <Crest name={selected.name} size={26} />
        <div className="cmp-slot-meta">
          <b>{selected.name}</b>
          <small>{selected.league ?? selected.tag ?? ''}</small>
        </div>
        <button type="button" className="cmp-slot-clear" onClick={onClear} aria-label={`Clear ${selected.name}`}>
          <IconX size={14} stroke={2.2} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="cmp-slot cmp-slot-input">
      <IconSearch size={15} stroke={2} className="cmp-slot-icon" aria-hidden="true" />
      <input
        type="search"
        value={query}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 140)}
        onChange={e => setQuery(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
      {focused && matches.length > 0 && (
        <ul className="cmp-dropdown" role="listbox">
          {matches.map(t => (
            <li key={t.id}>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onPick(t); setQuery(''); setFocused(false); }}
              >
                <Crest name={t.name} size={22} />
                <b>{t.name}</b>
                <small>{t.league}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlayerPickerInput({ placeholder, ariaLabel, selected, onPick, onClear, autoFocus = false }) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [found, setFound] = useState({ q: '', people: [] });

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/roster/v2/people?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then(r => (r.ok ? r.json() : { people: [] }))
        .then(d => setFound({ q, people: d.people ?? [] }), () => {});
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  const people = found.q === query.trim() ? found.people : [];

  if (selected && !focused) {
    return (
      <div className="cmp-slot cmp-slot-picked">
        <PersonPhoto handle={selected.handle} team={selected.team} size="chip" />
        <div className="cmp-slot-meta">
          <b>{selected.handle}</b>
          <small>{selected.team ?? 'Free agent'}</small>
        </div>
        <button type="button" className="cmp-slot-clear" onClick={onClear} aria-label={`Clear ${selected.handle}`}>
          <IconX size={14} stroke={2.2} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="cmp-slot cmp-slot-input">
      <IconSearch size={15} stroke={2} className="cmp-slot-icon" aria-hidden="true" />
      <input
        type="search"
        value={query}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 140)}
        onChange={e => setQuery(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
      {focused && people.length > 0 && (
        <ul className="cmp-dropdown" role="listbox">
          {people.map(p => (
            <li key={p.id}>
              <button
                type="button"
                onMouseDown={e => e.preventDefault()}
                onClick={() => { onPick(p); setQuery(''); setFocused(false); }}
              >
                <PersonPhoto handle={p.handle} team={p.now?.team} size="chip" />
                <b>{p.handle}</b>
                <small>{p.now ? p.now.team : 'Free agent'}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StatBarRow({ label, aVal, bVal, format = v => String(v), max, lowerWins = false }) {
  const hasA = aVal != null && Number.isFinite(Number(aVal));
  const hasB = bVal != null && Number.isFinite(Number(bVal));
  if (!hasA && !hasB) return null;
  const numA = hasA ? Number(aVal) : 0;
  const numB = hasB ? Number(bVal) : 0;
  const ceiling = max ?? Math.max(numA, numB, 1);
  const pctA = hasA ? Math.min(100, Math.max(4, (numA / ceiling) * 100)) : 0;
  const pctB = hasB ? Math.min(100, Math.max(4, (numB / ceiling) * 100)) : 0;
  const aEdge = hasA && hasB && numA !== numB && (lowerWins ? numA < numB : numA > numB);
  const bEdge = hasA && hasB && numA !== numB && (lowerWins ? numB < numA : numB > numA);

  return (
    <div className="cmp-stat-row">
      <div className="cmp-stat-side cmp-stat-left" data-edge={aEdge || undefined}>
        <strong className="cmp-stat-val">{hasA ? format(numA) : '—'}</strong>
        <div className="cmp-stat-track"><span style={{ width: `${pctA}%` }} /></div>
      </div>
      <span className="cmp-stat-label">{label}</span>
      <div className="cmp-stat-side cmp-stat-right" data-edge={bEdge || undefined}>
        <div className="cmp-stat-track"><span style={{ width: `${pctB}%` }} /></div>
        <strong className="cmp-stat-val">{hasB ? format(numB) : '—'}</strong>
      </div>
    </div>
  );
}

function FormDots({ recent = [] }) {
  if (!recent.length) return <span className="cmp-form-empty">No 2026 matches</span>;
  return (
    <span className="cmp-form" aria-label={`Recent form: ${recent.join(' ')}`}>
      {recent.map((r, i) => <i key={i} data-res={r}>{r}</i>)}
    </span>
  );
}

function TeamRosterColumn({ team, memberships, playerStats }) {
  const players = memberships.filter(m => m.kind === 'player' && listed(m));
  const staff = memberships.filter(m => m.kind !== 'player' && listed(m));

  const renderRow = m => {
    const st = playerStats?.[m.handle.toLowerCase()];
    const agent = st?.topAgents?.[0]?.agent;
    return (
      <li key={m.personId} className="cmp-roster-row">
        <Link className="cmp-roster-who" to={personPath(m)}>
          <PersonPhoto handle={m.handle} team={team.name} size="chip" />
          <span className="cmp-roster-id">
            <b>{m.handle}</b>
            <small>
              {m.kind !== 'player' ? title(m.role) : (agent ? title(agent) : (m.status && m.status.toLowerCase() !== 'active' ? title(m.status) : 'Player'))}
              {m.contractEnd ? ` ${shortContract(m.contractEnd)}` : ''}
            </small>
          </span>
        </Link>
        {st ? (
          <span className="cmp-roster-nums">
            {st.r2 != null && <b title="Rating 2.0">{st.r2.toFixed(2)}</b>}
            {st.acs != null && <small title="Average Combat Score">{st.acs} ACS</small>}
          </span>
        ) : (
          <span className="cmp-roster-nums cmp-roster-nums-dim">
            <small>{m.contractEnd ? shortContract(m.contractEnd) : '—'}</small>
          </span>
        )}
      </li>
    );
  };

  return (
    <div className="cmp-roster-col">
      <div className="cmp-roster-col-head">
        <Crest name={team.name} size={22} />
        <Link to={teamPath(team)}>{team.name}</Link>
        <span>{players.length}P{staff.length ? ` / ${staff.length}S` : ''}</span>
      </div>
      <ul className="cmp-roster-list">
        {players.map(renderRow)}
      </ul>
      {staff.length > 0 && (
        <>
          <p className="cmp-roster-sub">Coaching & Staff</p>
          <ul className="cmp-roster-list cmp-roster-staff">
            {staff.map(renderRow)}
          </ul>
        </>
      )}
    </div>
  );
}

function EraDiffView({ a, b, set }) {
  const people = new Map();
  for (const [side, d] of [['a', a.shown], ['b', b.shown]]) {
    for (const m of (d?.memberships ?? []).filter(listed)) {
      const entry = people.get(m.personId) ?? { m, a: null, b: null };
      entry[side] = m;
      people.set(m.personId, entry);
    }
  }
  const today = isoDay(new Date());
  const presets = [
    ['-30d', isoOf(endOf(today) - 30 * DAY)],
    ['-90d', isoOf(endOf(today) - 90 * DAY)],
    ['-6m', isoOf(endOf(today) - 182 * DAY)],
    ['-1y', isoOf(endOf(today) - 365 * DAY)],
  ];
  const groups = [
    ['Left', `Only on ${a.on}`, [...people.values()].filter(x => x.a && !x.b)],
    ['Stayed', 'On both dates', [...people.values()].filter(x => x.a && x.b)],
    ['Joined', `Only on ${b.on}`, [...people.values()].filter(x => !x.a && x.b)],
  ];
  const trackedMin = Math.min(...(a.shown?.sources ?? []).map(s => s.trackedSince ?? Infinity));

  return (
    <div className="cmp-sections">
      <div className="cmp-era-bar">
        <div className="cmp-era-dates">
          <label className="cmp-date-field">
            <span>From</span>
            <input type="date" value={a.on} max={today} onChange={e => e.target.value && set({ ad: e.target.value === today ? null : e.target.value })} />
          </label>
          <span className="cmp-era-arrow">→</span>
          <label className="cmp-date-field">
            <span>To</span>
            <input type="date" value={b.on} max={today} onChange={e => e.target.value && set({ bd: e.target.value === today ? null : e.target.value })} />
          </label>
        </div>
        <div className="cmp-era-presets">
          {presets.map(([label, iso]) => (
            <button
              key={label}
              type="button"
              className={`team-pill${a.on === iso && b.on === today ? ' is-active' : ''}`}
              onClick={() => set({ ad: iso, bd: null })}
            >
              {label} → Now
            </button>
          ))}
        </div>
      </div>

      {endOf(a.on) < trackedMin && <p className="note">Selected “From” date is before tracking began for this team.</p>}

      {groups.map(([badge, subtitle, list]) => list.length > 0 && (
        <section key={badge} className="roster-block">
          <h2 className="sum"><b>{list.length}</b><span>{badge} ({subtitle})</span></h2>
          <ul className="team-list compare-list">
            {list.map(({ m, a: left, b: right }) => (
              <li key={m.personId}>
                <Link className="change-who" to={personPath(m)}>
                  <PersonPhoto handle={m.handle} team={(left ?? right).team} size="chip" />{m.handle}
                </Link>
                <span className="change-role">{m.kind === 'player' ? '' : title((left ?? right).role)}</span>
                {left && right && left.role !== right.role && <span className="team-cell"><small>Role</small>{title(left.role)} → {title(right.role)}</span>}
                {left && right && left.status !== right.status && <span className="team-cell"><small>Status</small>{title(left.status)} → {title(right.status)}</span>}
                {left && right && left.contractEnd !== right.contractEnd && <span className="team-cell"><small>Contract</small>{left.contractEnd ?? '—'} → {right.contractEnd ?? '—'}</span>}
                {[left, right].some(x => x?.presence === 'possible') && <span className="team-uncertain">Change window</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TeamMatchupView({ a, b, set, showDates }) {
  const today = isoDay(new Date());
  const teamA = a.shown.team;
  const teamB = b.shown.team;

  const feedPath = `/api/feed/compare/teams?a=${encodeURIComponent(teamA.name)}&atag=${encodeURIComponent(teamA.tag ?? '')}&b=${encodeURIComponent(teamB.name)}&btag=${encodeURIComponent(teamB.tag ?? '')}`;
  const { data: feed } = useFeedCompare(feedPath);
  const { data: graphA } = useRoster(`/api/roster/v2/teams/${encodeURIComponent(teamA.id)}/graph`);
  const { data: graphB } = useRoster(`/api/roster/v2/teams/${encodeURIComponent(teamB.id)}/graph`);

  const sumA = useMemo(() => rosterSummary(a.shown.memberships, endOf(a.on)), [a.shown, a.on]);
  const sumB = useMemo(() => rosterSummary(b.shown.memberships, endOf(b.on)), [b.shown, b.on]);

  const connections = useMemo(() => {
    const activeA = new Set(a.shown.memberships.filter(listed).map(m => m.personId));
    const activeB = new Set(b.shown.memberships.filter(listed).map(m => m.personId));
    return teamConnections(teamA.id, teamB.id, graphA?.links, graphB?.links, activeA, activeB);
  }, [teamA.id, teamB.id, graphA, graphB, a.shown, b.shown]);

  const mapRows = useMemo(() => {
    const mapA = new Map((feed?.a?.maps ?? []).map(m => [m.map, m]));
    const mapB = new Map((feed?.b?.maps ?? []).map(m => [m.map, m]));
    const allMaps = [...new Set([...mapA.keys(), ...mapB.keys()])];
    return allMaps
      .map(name => ({ name, a: mapA.get(name) ?? null, b: mapB.get(name) ?? null }))
      .sort((x, y) => ((y.a?.played ?? 0) + (y.b?.played ?? 0)) - ((x.a?.played ?? 0) + (x.b?.played ?? 0)) || x.name.localeCompare(y.name));
  }, [feed]);

  const hasMatches = (feed?.a?.record?.matches ?? 0) > 0 || (feed?.b?.record?.matches ?? 0) > 0;
  const h2h = feed?.h2h;

  return (
    <div className="cmp-sections">
      {showDates && (
        <div className="cmp-era-bar">
          <div className="cmp-era-dates">
            <label className="cmp-date-field">
              <span>{teamA.tag || teamA.name}</span>
              <input type="date" value={a.on} max={today} onChange={e => e.target.value && set({ ad: e.target.value === today ? null : e.target.value })} />
            </label>
            <label className="cmp-date-field">
              <span>{teamB.tag || teamB.name}</span>
              <input type="date" value={b.on} max={today} onChange={e => e.target.value && set({ bd: e.target.value === today ? null : e.target.value })} />
            </label>
          </div>
        </div>
      )}

      {/* Matchup Overview Banner */}
      <section className="cmp-card cmp-overview">
        <div className="cmp-ov-side cmp-ov-left">
          <span className="cmp-ov-league">{teamA.league}</span>
          <strong className="cmp-ov-rec">
            {feed?.a?.record?.matches ? `${feed.a.record.wins}–${feed.a.record.losses}` : `${sumA.players.length} Players`}
          </strong>
          <FormDots recent={feed?.a?.recent} />
        </div>
        <div className="cmp-ov-center">
          <span className="cmp-ov-kicker">2026 H2H</span>
          <strong className="cmp-ov-h2h">
            {h2h && (h2h.aWins > 0 || h2h.bWins > 0) ? `${h2h.aWins} – ${h2h.bWins}` : '0 – 0'}
          </strong>
          <small>{h2h?.matches?.length ? `${h2h.matches.length} ${h2h.matches.length === 1 ? 'series' : 'series'}` : 'No 2026 meetings'}</small>
        </div>
        <div className="cmp-ov-side cmp-ov-right">
          <span className="cmp-ov-league">{teamB.league}</span>
          <strong className="cmp-ov-rec">
            {feed?.b?.record?.matches ? `${feed.b.record.wins}–${feed.b.record.losses}` : `${sumB.players.length} Players`}
          </strong>
          <FormDots recent={feed?.b?.recent} />
        </div>
      </section>

      {/* Side-by-side Rosters */}
      <section className="roster-block">
        <h2 className="sum"><span>Rosters</span></h2>
        <div className="cmp-roster-grid">
          <TeamRosterColumn team={teamA} memberships={a.shown.memberships} playerStats={feed?.a?.players} />
          <TeamRosterColumn team={teamB} memberships={b.shown.memberships} playerStats={feed?.b?.players} />
        </div>
      </section>

      {/* Roster stability & contracts */}
      <section className="roster-block">
        <h2 className="sum"><span>Roster Profile</span></h2>
        <div className="cmp-card cmp-stats-card">
          <StatBarRow label="Avg Tenure" aVal={sumA.avgDays} bVal={sumB.avgDays} format={formatTenure} />
          <StatBarRow label="Active Players" aVal={sumA.players.length} bVal={sumB.players.length} max={7} />
          <StatBarRow label="Coaching & Staff" aVal={sumA.staff.length} bVal={sumB.staff.length} max={6} />
          <div className="cmp-stat-row cmp-stat-row-text">
            <div className="cmp-stat-side cmp-stat-left">
              <strong className="cmp-stat-val">{sumA.nextExpiry ? `${sumA.expiringCount} in ${sumA.nextExpiry}` : '—'}</strong>
            </div>
            <span className="cmp-stat-label">Next Expiry</span>
            <div className="cmp-stat-side cmp-stat-right">
              <strong className="cmp-stat-val">{sumB.nextExpiry ? `${sumB.expiringCount} in ${sumB.nextExpiry}` : '—'}</strong>
            </div>
          </div>
          {hasMatches && (
            <StatBarRow
              label="2026 Map Win %"
              aVal={feed.a.record.mapWins + feed.a.record.mapLosses > 0 ? Math.round((feed.a.record.mapWins / (feed.a.record.mapWins + feed.a.record.mapLosses)) * 100) : null}
              bVal={feed.b.record.mapWins + feed.b.record.mapLosses > 0 ? Math.round((feed.b.record.mapWins / (feed.b.record.mapWins + feed.b.record.mapLosses)) * 100) : null}
              format={v => `${v}%`}
              max={100}
            />
          )}
        </div>
      </section>

      {/* Head-to-head series */}
      {h2h?.matches?.length > 0 && (
        <section className="roster-block">
          <h2 className="sum"><b>{h2h.matches.length}</b><span>Head-to-Head Series</span></h2>
          <ul className="cmp-h2h-list">
            {h2h.matches.map(s => (
              <li key={s.matchId} className="cmp-card cmp-h2h-item">
                <div className="cmp-h2h-top">
                  <span className="cmp-h2h-stage">{s.stage || 'VCT 2026'}</span>
                  <strong className="cmp-h2h-score">
                    <em data-win={s.winner === 'a' || undefined}>{s.scoreA}</em>
                    <span>–</span>
                    <em data-win={s.winner === 'b' || undefined}>{s.scoreB}</em>
                  </strong>
                  <span className="cmp-h2h-date">{s.startsAt ? rosterDay(s.startsAt) : ''}</span>
                </div>
                {s.maps?.length > 0 && (
                  <div className="cmp-h2h-maps">
                    {s.maps.map((mp, idx) => (
                      <span key={idx} className="cmp-map-chip">
                        <b>{mp.map}</b> {mp.scoreA}–{mp.scoreB}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Map Pool */}
      {mapRows.length > 0 && (
        <section className="roster-block">
          <h2 className="sum"><b>{mapRows.length}</b><span>2026 Map Pool</span></h2>
          <div className="cmp-card cmp-stats-card">
            {mapRows.map(({ name, a: ma, b: mb }) => {
              const wrA = ma && ma.played > 0 ? Math.round((ma.wins / ma.played) * 100) : null;
              const wrB = mb && mb.played > 0 ? Math.round((mb.wins / mb.played) * 100) : null;
              return (
                <div key={name} className="cmp-map-row">
                  <div className="cmp-stat-side cmp-stat-left" data-edge={wrA != null && wrB != null && wrA > wrB || undefined}>
                    <span className="cmp-map-meta">
                      <strong>{wrA != null ? `${wrA}%` : '—'}</strong>
                      {ma && <small>{ma.wins}–{ma.losses}</small>}
                    </span>
                    <div className="cmp-stat-track"><span style={{ width: `${wrA ?? 0}%` }} /></div>
                  </div>
                  <span className="cmp-stat-label">{name}</span>
                  <div className="cmp-stat-side cmp-stat-right" data-edge={wrA != null && wrB != null && wrB > wrA || undefined}>
                    <div className="cmp-stat-track"><span style={{ width: `${wrB ?? 0}%` }} /></div>
                    <span className="cmp-map-meta">
                      <strong>{wrB != null ? `${wrB}%` : '—'}</strong>
                      {mb && <small>{mb.wins}–{mb.losses}</small>}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Crossed Paths (Riot GCD history) */}
      <section className="roster-block">
        <h2 className="sum"><span>Crossed Paths</span></h2>
        {connections.alumni.length === 0 && connections.teammates.length === 0 ? (
          <p className="cmp-quiet">No shared alumni or former teammates between these rosters in tracked history.</p>
        ) : (
          <div className="cmp-paths">
            {connections.alumni.length > 0 && (
              <div className="cmp-card cmp-path-box">
                <h3>Shared Alumni <b>{connections.alumni.length}</b></h3>
                <ul className="cmp-chip-list">
                  {connections.alumni.map(p => (
                    <li key={p.personId}>
                      <Link className="team-pill" to={personPath(p)}>
                        <PersonPhoto handle={p.handle} team={p.onA ? teamA.name : p.onB ? teamB.name : null} size="chip" />
                        <span>{p.handle}</span>
                        {(p.onA || p.onB) && <small>{p.onA ? (teamA.tag || 'A') : (teamB.tag || 'B')}</small>}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {connections.teammates.length > 0 && (
              <div className="cmp-card cmp-path-box">
                <h3>Former Teammates <b>{connections.teammates.length}</b></h3>
                <ul className="cmp-teammates">
                  {connections.teammates.slice(0, 8).map((t, i) => (
                    <li key={i}>
                      <Link to={personPath(t.a)}>{t.a.handle}</Link>
                      <span className="cmp-x">×</span>
                      <Link to={personPath(t.b)}>{t.b.handle}</Link>
                      <small>on <Link to={teamPath({ id: t.teamId, name: t.team })}>{t.team}</Link></small>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function PlayerMatchupView({ pa, pb }) {
  const personA = pa.shown.person;
  const personB = pb.shown.person;
  const curA = pa.shown.memberships.find(listed) ?? pa.shown.memberships.at(-1);
  const curB = pb.shown.memberships.find(listed) ?? pb.shown.memberships.at(-1);

  const { data: feed } = useFeedCompare(`/api/feed/compare/players?a=${encodeURIComponent(personA.handle)}&b=${encodeURIComponent(personB.handle)}`);
  const conn = useMemo(() => playerConnections(pa.shown.memberships, pb.shown.memberships), [pa.shown, pb.shown]);

  const sa = feed?.a?.found ? feed.a : null;
  const sb = feed?.b?.found ? feed.b : null;
  const hasStats = Boolean(sa || sb);

  return (
    <div className="cmp-sections">
      {/* Player Hero Strip */}
      <section className="cmp-card cmp-player-hero">
        <div className="cmp-ph-side">
          <PersonPhoto handle={personA.handle} team={curA?.team} size="hero" />
          <div className="cmp-ph-info">
            <Link className="cmp-ph-name" to={personPath(personA)}>{personA.handle}</Link>
            {curA && (
              <Link className="cmp-ph-team" to={teamPath(curA)}>
                <Crest name={curA.team} size={16} />{curA.team}
              </Link>
            )}
            <small>{curA?.contractEnd ? `Contract ${shortContract(curA.contractEnd)}` : 'No active contract'}</small>
          </div>
        </div>
        <div className="cmp-vs-badge" aria-hidden="true">VS</div>
        <div className="cmp-ph-side cmp-ph-right">
          <div className="cmp-ph-info">
            <Link className="cmp-ph-name" to={personPath(personB)}>{personB.handle}</Link>
            {curB && (
              <Link className="cmp-ph-team" to={teamPath(curB)}>
                <Crest name={curB.team} size={16} />{curB.team}
              </Link>
            )}
            <small>{curB?.contractEnd ? `Contract ${shortContract(curB.contractEnd)}` : 'No active contract'}</small>
          </div>
          <PersonPhoto handle={personB.handle} team={curB?.team} size="hero" />
        </div>
      </section>

      {/* Connection / H2H Badges */}
      <div className="cmp-badge-row">
        {conn.teammateOn.length > 0 ? (
          <span className="cmp-badge cmp-badge-win">
            Teammates on {conn.teammateOn.map(t => t.team).join(', ')}
          </span>
        ) : conn.sharedOrgs.length > 0 ? (
          <span className="cmp-badge">
            Shared org: {conn.sharedOrgs.map(t => t.team).join(', ')}
          </span>
        ) : (
          <span className="cmp-badge">Never teammates in tracked history</span>
        )}
        {feed?.h2h?.againstMaps > 0 && (
          <span className="cmp-badge">
            2026 H2H: {feed.h2h.aWinsAgainst}–{feed.h2h.bWinsAgainst} ({feed.h2h.againstMaps} maps)
          </span>
        )}
        {feed?.h2h?.togetherMaps > 0 && (
          <span className="cmp-badge">
            Played together: {feed.h2h.togetherMaps} maps in 2026
          </span>
        )}
      </div>

      {/* 2026 Stats */}
      <section className="roster-block">
        <h2 className="sum"><span>2026 Match Stats</span></h2>
        {hasStats ? (
          <div className="cmp-card cmp-stats-card">
            <StatBarRow label="Rating 2.0" aVal={sa?.r2} bVal={sb?.r2} format={v => v.toFixed(2)} max={1.6} />
            <StatBarRow label="ACS" aVal={sa?.acs} bVal={sb?.acs} max={300} />
            <StatBarRow label="K / D" aVal={sa?.kd} bVal={sb?.kd} format={v => v.toFixed(2)} max={1.8} />
            <StatBarRow label="ADR" aVal={sa?.adr} bVal={sb?.adr} max={200} />
            <StatBarRow label="KAST %" aVal={sa?.kast} bVal={sb?.kast} format={v => `${v}%`} max={100} />
            <StatBarRow label="HS %" aVal={sa?.hs} bVal={sb?.hs} format={v => `${v}%`} max={50} />
            <StatBarRow label="FK / Map" aVal={sa?.fkPerMap} bVal={sb?.fkPerMap} format={v => v.toFixed(2)} max={5} />
            <StatBarRow label="Clutches" aVal={sa?.clutches} bVal={sb?.clutches} />
            <StatBarRow label="Multi-Kills" aVal={sa?.multiKills} bVal={sb?.multiKills} />
            <StatBarRow label="Maps Played" aVal={sa?.maps} bVal={sb?.maps} />
          </div>
        ) : (
          <p className="cmp-quiet">No 2026 tracked match stats recorded for either player yet — showing career & contract history below.</p>
        )}
      </section>

      {/* Agent Pools */}
      {hasStats && ((sa?.agents?.length ?? 0) > 0 || (sb?.agents?.length ?? 0) > 0) && (
        <section className="roster-block">
          <h2 className="sum"><span>Agent Pool</span></h2>
          <div className="cmp-roster-grid">
            {[
              [personA.handle, sa?.agents ?? []],
              [personB.handle, sb?.agents ?? []],
            ].map(([name, agents]) => (
              <div key={name} className="cmp-card cmp-agents-box">
                <h3>{name}</h3>
                {agents.length === 0 ? <p className="cmp-quiet">No tracked maps</p> : (
                  <ul className="cmp-agent-list">
                    {agents.map(ag => (
                      <li key={ag.agent}>
                        <b>{title(ag.agent)}</b>
                        <span>{ag.maps} {ag.maps === 1 ? 'map' : 'maps'}</span>
                        <small>{ag.r2 != null ? `${ag.r2.toFixed(2)} R2` : `${ag.winRate}% WR`}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Career Tenures */}
      <section className="roster-block">
        <h2 className="sum"><span>Career History</span></h2>
        <div className="cmp-roster-grid">
          {[
            [personA, pa.shown.memberships],
            [personB, pb.shown.memberships],
          ].map(([person, list]) => (
            <div key={person.id} className="cmp-card cmp-career-box">
              <h3>{person.handle} <b>{list.length} {list.length === 1 ? 'stint' : 'stints'}</b></h3>
              <ul className="cmp-career-list">
                {[...list].reverse().map(m => (
                  <li key={m.id}>
                    <Link to={teamPath(m)}>
                      <Crest name={m.team} size={18} />
                      <b>{m.team}</b>
                    </Link>
                    <small>
                      {new Date(m.joined.by * 1000).getFullYear()}
                      {m.left ? `–${new Date(m.left.after * 1000).getFullYear()}` : '–Now'}
                    </small>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export default function Compare() {
  const [params, setParams] = useSearchParams();
  const today = isoDay(new Date());
  const mode = params.get('mode') === 'players' ? 'players' : 'teams';
  const [showDates, setShowDates] = useState(false);
  const [editing, setEditing] = useState(null); // 'a' | 'b' | null when in active view

  const { data: teamList } = useRoster('/api/roster/v2/teams');
  const teams = useMemo(() => teamList?.teams ?? [], [teamList]);

  const a = useCompareTeamSide('a', params, today, mode === 'teams');
  const b = useCompareTeamSide('b', params, today, mode === 'teams');
  const pa = useComparePlayerSide('pa', params, mode === 'players');
  const pb = useComparePlayerSide('pb', params, mode === 'players');

  const set = patch => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };

  const setMode = nextMode => {
    setEditing(null);
    if (nextMode === 'players') {
      const next = new URLSearchParams();
      next.set('mode', 'players');
      if (params.get('pa')) next.set('pa', params.get('pa'));
      if (params.get('pb')) next.set('pb', params.get('pb'));
      setParams(next, { replace: true });
    } else {
      const next = new URLSearchParams();
      if (params.get('a')) next.set('a', params.get('a'));
      if (params.get('b')) next.set('b', params.get('b'));
      if (params.get('ad')) next.set('ad', params.get('ad'));
      if (params.get('bd')) next.set('bd', params.get('bd'));
      setParams(next, { replace: true });
    }
  };

  const ready = mode === 'teams' ? Boolean(a.shown && b.shown) : Boolean(pa.shown && pb.shown);
  const loadingSelection = mode === 'teams'
    ? Boolean(a.id && b.id && !ready && !a.error && !b.error)
    : Boolean(pa.id && pb.id && !ready && !pa.error && !pb.error);
  const sameTeam = mode === 'teams' && Boolean(a.shown && b.shown && a.shown.team.id === b.shown.team.id);
  const hasCustomDates = Boolean(params.get('ad') || params.get('bd'));

  const tPicks = useMemo(() => teamSuggestions(teams), [teams]);
  const pPicks = useMemo(() => playerSuggestions(teams), [teams]);

  const selectedTeamA = a.shown?.team ?? teams.find(t => String(t.id) === a.id) ?? null;
  const selectedTeamB = b.shown?.team ?? teams.find(t => String(t.id) === b.id) ?? null;
  const selectedPlayerA = pa.shown ? { id: pa.shown.person.id, handle: pa.shown.person.handle, team: pa.shown.memberships.find(listed)?.team } : null;
  const selectedPlayerB = pb.shown ? { id: pb.shown.person.id, handle: pb.shown.person.handle, team: pb.shown.memberships.find(listed)?.team } : null;

  const swap = () => {
    if (mode === 'teams') set({ a: b.id, b: a.id, ad: params.get('bd'), bd: params.get('ad') });
    else set({ pa: pb.id, pb: pa.id });
  };
  const clearAll = () => {
    setEditing(null);
    if (mode === 'teams') set({ a: null, b: null, ad: null, bd: null });
    else set({ pa: null, pb: null });
  };

  const modeToggle = (
    <GlassSegment value={mode} role="group" label="Compare mode" className="cmp-mode-seg">
      <button type="button" className={`hud-tab${mode === 'teams' ? ' on' : ''}`} aria-pressed={mode === 'teams'} onClick={() => setMode('teams')}>
        <IconUsers size={15} stroke={2} aria-hidden="true" /><span>Teams</span>
      </button>
      <button type="button" className={`hud-tab${mode === 'players' ? ' on' : ''}`} aria-pressed={mode === 'players'} onClick={() => setMode('players')}>
        <IconUser size={15} stroke={2} aria-hidden="true" /><span>Players</span>
      </button>
    </GlassSegment>
  );

  // Middle-anchored empty canvas before both sides are selected.
  if (!ready) {
    return (
      <section className="stage-center cmp-stage">
        {modeToggle}
        <div className="stage-head">
          <h1>{mode === 'teams' ? 'Compare Teams' : 'Compare Players'}</h1>
          <p className="stage-sub">
            {mode === 'teams'
              ? 'Head-to-head results, 2026 map pools, side-by-side rosters, and crossed paths.'
              : '2026 match ratings, agent pools, career timelines, and teammate history.'}
          </p>
        </div>

        <div className="cmp-dock">
          {mode === 'teams' ? (
            <>
              <TeamPickerInput
                placeholder="Search Team A…"
                ariaLabel="Team A"
                teams={teams}
                selected={selectedTeamA}
                onPick={t => set({ a: String(t.id) })}
                onClear={() => set({ a: null, ad: null })}
              />
              <span className="cmp-dock-vs" aria-hidden="true">VS</span>
              <TeamPickerInput
                placeholder="Search Team B…"
                ariaLabel="Team B"
                teams={teams}
                selected={selectedTeamB}
                onPick={t => set({ b: String(t.id) })}
                onClear={() => set({ b: null, bd: null })}
              />
            </>
          ) : (
            <>
              <PlayerPickerInput
                placeholder="Search Player A…"
                ariaLabel="Player A"
                selected={selectedPlayerA}
                onPick={p => set({ pa: String(p.id) })}
                onClear={() => set({ pa: null })}
              />
              <span className="cmp-dock-vs" aria-hidden="true">VS</span>
              <PlayerPickerInput
                placeholder="Search Player B…"
                ariaLabel="Player B"
                selected={selectedPlayerB}
                onPick={p => set({ pb: String(p.id) })}
                onClear={() => set({ pb: null })}
              />
            </>
          )}
        </div>

        {loadingSelection && <p className="stage-hint">Loading comparison…</p>}
        {(a.error || b.error || pa.error || pb.error) && (
          <p className="error" role="alert">{a.error || b.error || pa.error || pb.error}</p>
        )}

        {mode === 'teams' && tPicks.length > 0 && (
          <div className="stage-chips" aria-label="Suggested matchups">
            {tPicks.map(p => (
              <button
                key={`${p.a.id}-${p.b.id}`}
                type="button"
                className="team-pill"
                onClick={() => set({ a: String(p.a.id), b: String(p.b.id), ad: null, bd: null })}
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              className="team-pill"
              onClick={() => set({ a: String(tPicks[0].a.id), b: String(tPicks[0].a.id), ad: isoOf(endOf(today) - 90 * DAY), bd: null })}
            >
              <IconHistory size={13} stroke={2} aria-hidden="true" />
              {tPicks[0].a.tag || tPicks[0].a.name} eras
            </button>
          </div>
        )}

        {mode === 'players' && pPicks.length > 0 && (
          <div className="stage-chips" aria-label="Suggested player comparisons">
            {pPicks.map(p => (
              <button
                key={`${p.a.id}-${p.b.id}`}
                type="button"
                className="team-pill"
                onClick={() => set({ mode: 'players', pa: String(p.a.id), pb: String(p.b.id) })}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="roster-page cmp-active">
      <div className="cmp-topbar">
        {modeToggle}
        <div className="cmp-topbar-actions">
          <button type="button" className="team-pill" onClick={swap} title="Swap sides">
            <IconArrowsLeftRight size={14} stroke={2} aria-hidden="true" />Swap
          </button>
          {mode === 'teams' && !sameTeam && (
            <button
              type="button"
              className={`team-pill${showDates || hasCustomDates ? ' is-active' : ''}`}
              onClick={() => setShowDates(v => !v)}
              aria-pressed={showDates || hasCustomDates}
            >
              <IconCalendar size={14} stroke={2} aria-hidden="true" />Dates
            </button>
          )}
          <button type="button" className="ghost cmp-clear-btn" onClick={clearAll}>Clear</button>
        </div>
      </div>

      {/* Compact switcher header */}
      <div className="cmp-header-strip">
        <div className="cmp-header-side">
          {editing === 'a' ? (
            mode === 'teams' ? (
              <TeamPickerInput
                placeholder="Switch Team A…"
                ariaLabel="Switch Team A"
                teams={teams}
                selected={null}
                autoFocus
                onPick={t => { set({ a: String(t.id) }); setEditing(null); }}
                onClear={() => setEditing(null)}
              />
            ) : (
              <PlayerPickerInput
                placeholder="Switch Player A…"
                ariaLabel="Switch Player A"
                selected={null}
                autoFocus
                onPick={p => { set({ pa: String(p.id) }); setEditing(null); }}
                onClear={() => setEditing(null)}
              />
            )
          ) : (
            <div className="cmp-picked-head">
              {mode === 'teams' ? (
                <>
                  <Crest name={a.shown.team.name} size={32} />
                  <Link className="cmp-picked-title" to={teamPath(a.shown.team)}>{a.shown.team.name}</Link>
                </>
              ) : (
                <>
                  <PersonPhoto handle={pa.shown.person.handle} team={selectedPlayerA?.team} size="chip" />
                  <Link className="cmp-picked-title" to={personPath(pa.shown.person)}>{pa.shown.person.handle}</Link>
                </>
              )}
              <button type="button" className="cmp-switch-btn" onClick={() => setEditing('a')}>Switch</button>
            </div>
          )}
        </div>

        <span className="cmp-header-vs" aria-hidden="true">{sameTeam ? 'ERA' : 'VS'}</span>

        <div className="cmp-header-side cmp-header-side-right">
          {editing === 'b' ? (
            mode === 'teams' ? (
              <TeamPickerInput
                placeholder="Switch Team B…"
                ariaLabel="Switch Team B"
                teams={teams}
                selected={null}
                autoFocus
                onPick={t => { set({ b: String(t.id) }); setEditing(null); }}
                onClear={() => setEditing(null)}
              />
            ) : (
              <PlayerPickerInput
                placeholder="Switch Player B…"
                ariaLabel="Switch Player B"
                selected={null}
                autoFocus
                onPick={p => { set({ pb: String(p.id) }); setEditing(null); }}
                onClear={() => setEditing(null)}
              />
            )
          ) : (
            <div className="cmp-picked-head cmp-picked-head-right">
              <button type="button" className="cmp-switch-btn" onClick={() => setEditing('b')}>Switch</button>
              {mode === 'teams' ? (
                <>
                  <Link className="cmp-picked-title" to={teamPath(b.shown.team)}>{b.shown.team.name}</Link>
                  <Crest name={b.shown.team.name} size={32} />
                </>
              ) : (
                <>
                  <Link className="cmp-picked-title" to={personPath(pb.shown.person)}>{pb.shown.person.handle}</Link>
                  <PersonPhoto handle={pb.shown.person.handle} team={selectedPlayerB?.team} size="chip" />
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {mode === 'teams' && sameTeam && <EraDiffView a={a} b={b} set={set} />}
      {mode === 'teams' && !sameTeam && <TeamMatchupView a={a} b={b} set={set} showDates={showDates || hasCustomDates} />}
      {mode === 'players' && <PlayerMatchupView pa={pa} pb={pb} />}
    </section>
  );
}
