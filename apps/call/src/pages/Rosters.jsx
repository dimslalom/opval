import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IconLayoutGrid, IconList } from '@tabler/icons-react';
import { Crest } from '../components/Face';
import RosterSource from '../components/RosterSource';
import EventsBar from '../components/home/EventsBar';
import GlassSegment from '../components/home/GlassSegment';
import PortalSearch from '../components/home/PortalSearch';
import { TeamRosterCard, TeamRosterTable } from '../components/home/TeamRosterCard';
import MatchesRail from '../components/home/MatchesRail';
import TransfersRail from '../components/home/TransfersRail';
import { EVENTS } from '../lib/events';
import { fetchSchedule } from '../lib/feed';
import { useGlass } from '../lib/glass';
import { splitLeague } from '../lib/partners';
import { teamPath, title, useRoster } from '../lib/roster';
import '../styles/home.css';

const LEAGUES = [
  { id: 'AMERICAS', label: 'Americas', icon: '/assets/regions/americas.png' },
  { id: 'EMEA', label: 'EMEA', icon: '/assets/regions/emea.png' },
  { id: 'PACIFIC', label: 'Pacific', icon: '/assets/regions/pacific.png' },
  { id: 'CN', label: 'China', icon: '/assets/regions/china.png' },
];

const readPref = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
};

const writePref = (key, val) => {
  try { localStorage.setItem(key, val); } catch { /* private browsing */ }
};

// Public Main Page: VLR.gg + Liquipedia esports command center with OpVAL's visual Roster & Team UI.
export default function Rosters() {
  const [params, setParams] = useSearchParams();
  const { data, error } = useRoster('/api/roster/v2/teams');
  const { data: recent } = useRoster('/api/roster/v2/changes');

  const [query, setQuery] = useState('');
  const [view, setView] = useState(() => (readPref('opval:roster-view', 'cards') === 'table' ? 'table' : 'cards'));
  const [spoilersHidden, setSpoilersHidden] = useState(() => readPref('opval:spoilers', 'hidden') === 'hidden');
  const [selectedEventId, setSelectedEventId] = useState(null);

  // VCT match schedule (loaded independently so a feed outage never blocks rosters).
  const [matches, setMatches] = useState(null);
  const [feedFailed, setFeedFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    let live = true;
    Promise.all(EVENTS.map(async ev => {
      const schedule = await fetchSchedule(ev.id);
      return schedule?.map(m => ({ ...m, eventLabel: ev.name, eventId: ev.id })) ?? null;
    })).then(parts => {
      if (!live) return;
      setFeedFailed(parts.every(part => part === null));
      setMatches(parts.flatMap(part => part ?? []));
    }).catch(() => {
      if (live) { setFeedFailed(true); setMatches([]); }
    });
    return () => { live = false; };
  }, [reloadKey]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') setReloadKey(k => k + 1); };
    const t = setInterval(refresh, 120000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 30000);
    return () => clearInterval(t);
  }, []);

  const setViewMode = next => {
    setView(next);
    writePref('opval:roster-view', next);
  };

  const toggleSpoilers = () => {
    setSpoilersHidden(prev => {
      const next = !prev;
      writePref('opval:spoilers', next ? 'hidden' : 'shown');
      return next;
    });
  };

  // The four VCT leagues, plus any extra league a source lists (e.g. local demo data).
  const leagues = useMemo(() => [
    ...LEAGUES,
    ...[...new Set((data?.teams ?? []).map(t => t.league))]
      .filter(id => !LEAGUES.some(l => l.id === id))
      .map(id => ({ id, label: title(id) })),
  ], [data]);

  const rawLeague = params.get('league');
  const league = rawLeague === 'ALL'
    ? 'ALL'
    : (leagues.some(l => l.id === rawLeague) ? rawLeague : 'AMERICAS');
  const activeLeagueObj = leagues.find(l => l.id === league);

  const selectLeague = id => {
    setParams(id === 'AMERICAS' ? {} : { league: id }, { replace: true });
  };

  const q = query.trim().toLowerCase();
  const teamMatches = useMemo(() => {
    if (!q) return [];
    return (data?.teams ?? []).filter(t => {
      const rosterText = (t.roster ?? []).map(m => m.handle).join(' ');
      return `${t.name} ${t.tag ?? ''} ${t.league ?? ''} ${rosterText}`.toLowerCase().includes(q);
    });
  }, [data, q]);

  const { partners, others } = useMemo(
    () => (league === 'ALL'
      ? { partners: [], others: [] }
      : splitLeague(league, (data?.teams ?? []).filter(t => t.league === league))),
    [data, league],
  );

  const allLeagueGroups = useMemo(() => {
    if (league !== 'ALL' || !data) return [];
    return leagues.map(l => ({
      ...l,
      ...splitLeague(l.id, (data.teams ?? []).filter(t => t.league === l.id)),
    })).filter(g => g.partners.length > 0 || g.others.length > 0);
  }, [league, data, leagues]);

  const selectedEvent = useMemo(
    () => EVENTS.find(ev => ev.id === selectedEventId) ?? null,
    [selectedEventId],
  );

  const jumpRef = useRef(null);
  useGlass(jumpRef, { bezel: 16, scale: 32, blur: 1.4, chroma: 0.2, saturate: 1.6 });

  const liveMatchCount = useMemo(
    () => (matches ?? []).filter(m => m.status === 'live' || (m.status === 'upcoming' && m.startsAt && m.startsAt <= now)).length,
    [matches, now],
  );

  return (
    <div className="hp">
      <header className="hp-top">
        <div className="hp-top-title">
          <h1>Rosters &amp; Matches</h1>
          {data && <RosterSource sources={data.sources} now={data.generatedAt} />}
        </div>

        <PortalSearch query={query} onChange={setQuery} teams={data?.teams} />
      </header>

      <EventsBar
        events={EVENTS}
        matches={matches}
        now={now}
        selectedEventId={selectedEventId}
        onSelect={setSelectedEventId}
      />

      <nav ref={jumpRef} className="hp-jump" aria-label="Jump to section">
        <a href="#rosters">Rosters</a>
        <a href="#matches">Matches{liveMatchCount > 0 ? ` (${liveMatchCount} live)` : ''}</a>
        <a href="#transfers">Transfers{recent?.changes?.length ? ` (${recent.changes.length})` : ''}</a>
      </nav>

      <div className="hp-layout">
        <section className="hp-main" id="rosters" aria-label="VCT Teams and Rosters">
          <div className="hp-bar">
            {!q ? (
              <GlassSegment value={league} label="VCT League" className="hp-gseg-leagues">
                {leagues.map(l => (
                  <button
                    key={l.id}
                    type="button"
                    role="tab"
                    className={`hud-tab${league === l.id ? ' on' : ''}`}
                    aria-selected={league === l.id}
                    onClick={() => selectLeague(l.id)}
                  >
                    {l.icon && <img src={l.icon} alt="" width="16" height="16" />}
                    <span>{l.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  role="tab"
                  className={`hud-tab${league === 'ALL' ? ' on' : ''}`}
                  aria-selected={league === 'ALL'}
                  onClick={() => selectLeague('ALL')}
                >
                  <span>All VCT</span>
                </button>
              </GlassSegment>
            ) : (
              <div className="hp-search-summary">
                <span><b>{teamMatches.length}</b> {teamMatches.length === 1 ? 'team' : 'teams'} matching “{query.trim()}”</span>
                <button type="button" className="hp-text-btn" onClick={() => setQuery('')}>Clear</button>
              </div>
            )}

            <GlassSegment value={view} role="group" label="Roster layout" className="hp-gseg-view">
              <button
                type="button"
                className={`hud-tab${view === 'cards' ? ' on' : ''}`}
                aria-pressed={view === 'cards'}
                aria-label="Card view"
                title="Roster cards"
                onClick={() => setViewMode('cards')}
              >
                <IconLayoutGrid size={15} stroke={2} aria-hidden="true" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                className={`hud-tab${view === 'table' ? ' on' : ''}`}
                aria-pressed={view === 'table'}
                aria-label="Table view"
                title="Compact matrix"
                onClick={() => setViewMode('table')}
              >
                <IconList size={15} stroke={2} aria-hidden="true" />
                <span>Matrix</span>
              </button>
            </GlassSegment>
          </div>

          {error && <p className="error" role="alert">{error}</p>}

          {!data && !error && (
            <div className="hp-tgrid" aria-busy="true" aria-label="Loading rosters">
              {[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="hp-tcard-skel" />)}
            </div>
          )}

          {data && data.teams.length === 0 && (
            <p className="note">No teams yet. Rosters appear after the first complete read of Riot’s contract database.</p>
          )}

          {data && data.teams.length > 0 && (
            q ? (
              teamMatches.length > 0 ? (
                view === 'table'
                  ? <TeamRosterTable partners={teamMatches.map(team => ({ name: team.name, team }))} />
                  : (
                    <div className="hp-tgrid">
                      {teamMatches.map(t => <TeamRosterCard key={t.id} team={t} />)}
                    </div>
                  )
              ) : (
                <p className="note">No teams match “{query.trim()}”. Check player results in the search panel above.</p>
              )
            ) : league === 'ALL' ? (
              <div className="hp-all-leagues">
                {allLeagueGroups.map(group => (
                  <section key={group.id} className="hp-league-sec" aria-label={`${group.label} teams`}>
                    <header className="hp-league-head">
                      {group.icon && <img src={group.icon} alt="" width="18" height="18" />}
                      <h2>{group.label}</h2>
                      <span>{group.partners.length || group.others.length} teams</span>
                    </header>
                    {group.partners.length > 0 && (
                      view === 'table'
                        ? <TeamRosterTable partners={group.partners} />
                        : (
                          <div className="hp-tgrid">
                            {group.partners.map(p => <TeamRosterCard key={p.name} name={p.name} team={p.team} />)}
                          </div>
                        )
                    )}
                    {group.partners.length === 0 && group.others.length > 0 && (
                      <div className="hp-tgrid">
                        {group.others.map(t => <TeamRosterCard key={t.id} team={t} />)}
                      </div>
                    )}
                  </section>
                ))}
              </div>
            ) : (
              <>
                {partners.length > 0 && (
                  view === 'table'
                    ? <TeamRosterTable partners={partners} />
                    : (
                      <div className="hp-tgrid">
                        {partners.map(p => <TeamRosterCard key={p.name} name={p.name} team={p.team} />)}
                      </div>
                    )
                )}

                {others.length > 0 && (
                  <section className="hp-others">
                    <header className="hp-others-head">
                      <h2>{partners.length ? `Other ${activeLeagueObj?.label ?? league} teams` : `${activeLeagueObj?.label ?? league} teams`}</h2>
                      <span>{others.length}</span>
                    </header>
                    <ul className="hp-chips">
                      {others.map(t => (
                        <li key={t.id}>
                          <Link className="hp-chip" to={teamPath(t)}>
                            <Crest name={t.name} size={18} />
                            <span>{t.name}</span>
                            {t.players > 0 && <b>{t.players}</b>}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )
          )}
        </section>

        <aside className="hp-rail" aria-label="Live matches and transfers">
          <MatchesRail
            matches={matches}
            loading={matches == null}
            failed={feedFailed}
            now={now}
            eventFilter={selectedEvent}
            onClearEvent={() => setSelectedEventId(null)}
            spoilersHidden={spoilersHidden}
            onToggleSpoilers={toggleSpoilers}
          />
          <TransfersRail
            changes={recent?.changes ?? []}
            announced={data?.announced ?? []}
            activeLeague={league}
            activeLeagueLabel={activeLeagueObj?.label ?? league}
            loading={!recent && !data}
          />
        </aside>
      </div>
    </div>
  );
}
