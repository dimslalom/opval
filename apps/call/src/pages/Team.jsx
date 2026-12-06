import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { IconArrowLeft, IconColumns, IconFlask, IconTopologyStar3 } from '@tabler/icons-react';
import { Crest } from '../components/Face';
import RosterSource from '../components/RosterSource';
import RosterTimeline from '../components/RosterTimeline';
import RosterEvidence from '../components/RosterEvidence';
import RosterGraph from '../components/RosterGraph';
import PersonPhoto from '../components/PersonPhoto';
import { rosterDay as day } from '../lib/time';
import { DAY, endOf, isoDay, isoOf, title, useRoster, validIso, windowText } from '../lib/roster';
import { graphPath } from '../lib/rosterNetwork';
import { assignSeats, lineupEras } from '../lib/seats';
import { lastVisit, markVisit } from '../lib/visits';

const KIND = { player: 'Players', coach: 'Coaches', staff: 'Staff' };
const announcedDay = iso => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const shortMonth = t => new Date(t * 1000).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });
const yearOf = end => Number(/\d{4}/.exec(end ?? '')?.[0]) || null;
const shortContract = end => {
  const y = yearOf(end);
  return y ? `’${String(y).slice(-2)}` : end;
};
// Status values that are the default for their section, so not worth a flag.
const NORMAL = new Set(['active', 'staff']);

// One team at a chosen date. The date, timeline marker, lineup and evidence sheet stay in sync via `?on=`.
export default function Team() {
  const { teamId } = useParams();
  const [params, setParams] = useSearchParams();
  const today = isoDay(new Date());
  const on = validIso(params.get('on')) ?? today;
  const setOn = iso => setParams(iso >= today ? {} : { on: iso }, { replace: true });
  const [rev, setRev] = useState(0);
  const query = [on === today ? null : `at=${endOf(on)}`, rev ? `rev=${rev}` : null].filter(Boolean).join('&');
  const { data, error, loading } = useRoster(`/api/roster/v2/teams/${encodeURIComponent(teamId)}${query ? `?${query}` : ''}`);
  const [selectedId, setSelectedId] = useState(null);
  const { data: graph } = useRoster(`/api/roster/v2/teams/${encodeURIComponent(teamId)}/graph`);
  const [hot, setHot] = useState(null);
  const hover = id => ({ onMouseEnter: () => setHot(id), onMouseLeave: () => setHot(null), onFocus: () => setHot(id), onBlur: () => setHot(null) });
  const prevVisit = useMemo(() => lastVisit(teamId), [teamId]);
  const [fresh, setFresh] = useState(false);
  const [allSince, setAllSince] = useState(false);

  const shown = data && data.team.id === Number(teamId) ? data : null;
  const memberships = useMemo(() => shown?.memberships ?? [], [shown]);
  const listed = memberships.filter(m => m.presence === 'present' || m.presence === 'possible');
  const manual = on === today ? (shown?.announced ?? []) : [];
  const leaving = new Set(manual.filter(a => a.move === 'leave').map(a => `${a.kind}|${a.handle.toLowerCase()}`));
  const BASIS = { announced: 'Announced', reported: 'Reported' };
  const tracked = Math.min(...memberships.map(m => m.joined.by));
  const before = shown && Number.isFinite(tracked) && endOf(on) < tracked;

  const rows = useMemo(() => {
    const byPerson = new Map();
    for (const m of memberships) {
      if (!byPerson.has(m.personId)) byPerson.set(m.personId, { key: m.personId, label: m.handle, tenures: [] });
      if (m.kind !== 'player') byPerson.get(m.personId).tag = title(m.role);
      byPerson.get(m.personId).tenures.push(m);
    }
    const KIND_ORDER = { player: 0, coach: 1, staff: 2 };
    const sortKey = row => {
      const now = row.tenures.find(m => m.presence === 'present' || m.presence === 'possible');
      const last = Math.max(...row.tenures.map(m => m.lastSeenAt));
      return now ? [0, KIND_ORDER[now.kind] ?? 3, now.joined.by] : [1, 0, -last];
    };
    return [...byPerson.values()].map(row => ({ row, key: sortKey(row) }))
      .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
      .map(x => ({ ...x.row, current: x.key[0] === 0 }));
  }, [memberships]);

  const changes = useMemo(() => memberships.flatMap(m => [
    ...(m.joined.after != null ? [{ m, verb: 'Joined', w: m.joined }] : []),
    ...(m.left && !m.left.teamExit ? [{ m, verb: 'Left', w: m.left }] : []),
  ]).sort((a, b) => b.w.by - a.w.by), [memberships]);

  const selected = memberships.find(m => m.id === selectedId) ?? null;
  const eras = useMemo(() => (shown ? lineupEras(memberships, shown.reads ?? [], shown.latestRead) : []), [shown, memberships]);
  const bands = useMemo(() => eras.map(e => ({ start: e.start, end: e.next ?? shown.latestRead })).reverse(), [eras, shown]);
  const seats = useMemo(() => assignSeats(memberships), [memberships]);

  const returning = m => memberships.some(o => o.personId === m.personId && o.kind === m.kind && o.joined.by < m.joined.by);
  const since = m => {
    if (m.joined.after == null) return `≤ ${shortMonth(m.joined.by)}`;
    return `${returning(m) ? 'Back' : 'Since'} ${shortMonth(m.joined.by)}`;
  };
  const possibleNote = m => {
    const at = endOf(on);
    if (m.left && at >= m.left.after) return 'Left around date';
    if (at > m.lastSeenAt) return `Last seen ${shortMonth(m.lastSeenAt)}`;
    return 'Joined around date';
  };

  useEffect(() => { if (shown && on === today) markVisit(teamId, shown.latestRead); }, [shown, on, today, teamId]);
  useEffect(() => {
    if (!shown || on !== today) return undefined;
    const source = shown.sources[0];
    const timer = setInterval(async () => {
      try {
        const latest = (await (await fetch('/api/roster/v2/teams')).json()).sources.find(s => s.id === source?.id);
        if (latest?.lastChangeAt > (source?.lastChangeAt ?? 0)) setFresh(true);
      } catch { /* offline */ }
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [shown, on, today]);

  const sinceVisit = shown && on === today && prevVisit && shown.latestRead > prevVisit.read ? changes.filter(c => c.w.by > prevVisit.read) : [];
  const thisYear = new Date().getFullYear();
  const endsThisYear = end => yearOf(end) === thisYear;

  return <section className="roster-page team-page">
    <p className="team-back">
      <Link to={shown ? `/?league=${shown.team.league}` : '/'}><IconArrowLeft size={14} stroke={2} aria-hidden="true" />Rosters</Link>
    </p>
    {error && <p className="error" role="alert">{error}</p>}
    {!shown && !error && <p className="loading">Loading</p>}
    {shown && <>
      <header className="team-head">
        <Crest name={shown.team.name} size={52} />
        <div>
          <h1>{shown.team.name}</h1>
          <p className="team-meta">
            <span>{shown.team.league}</span>
            {shown.team.tag && <span>{shown.team.tag}</span>}
            {on === today && endOf(today) - shown.latestRead > 2 * DAY && <span className="team-meta-read">Read {day(shown.latestRead)}</span>}
          </p>
        </div>
      </header>

      <div className="team-toolbar" data-loading={loading}>
        <input id="roster-on" type="date" aria-label="Roster date" value={on} max={today} onChange={e => e.target.value && setOn(e.target.value)} />
        {on !== today && <button type="button" className="team-pill" onClick={() => setOn(today)}>Today</button>}
        <div className="team-toolbar-right">
          {on === today && <Link className="team-pill" to={`/sandbox?from=${shown.team.id}`}><IconFlask size={14} stroke={2} aria-hidden="true" />Sandbox</Link>}
          <Link className="team-pill" to={`/compare?a=${shown.team.id}&ad=${on === today && Number.isFinite(tracked) ? isoOf(Math.max(tracked, endOf(on) - 28 * DAY)) : on}&b=${shown.team.id}`}><IconColumns size={14} stroke={2} aria-hidden="true" />Compare</Link>
        </div>
        {fresh && <p className="team-fresh" role="status">New read available.
          <button type="button" className="ghost" onClick={() => { setFresh(false); setRev(r => r + 1); }}>Refresh</button></p>}
      </div>

      {sinceVisit.length > 0 && <section className="roster-block since-visit" aria-label="New changes">
        <h2 className="sum"><b>{sinceVisit.length}</b><span>new since {day(prevVisit.at)}</span></h2>
        <ul className="change-list">
          {(allSince ? sinceVisit : sinceVisit.slice(0, 6)).map(({ m, verb, w }) => <li key={`${m.id}-${verb}`} data-hot={hot === m.personId} {...hover(m.personId)}>
            <span className="change-verb" data-verb={verb}>{verb}</span>
            <button type="button" className="change-who" onClick={() => setSelectedId(m.id)}><PersonPhoto handle={m.handle} team={m.team} size="chip" />{m.handle}</button>
            <span className="change-role">{m.kind === 'player' ? '' : title(m.role)}</span>
            <span className="change-when">{windowText(w)}</span>
          </li>)}
        </ul>
        {sinceVisit.length > 6 && <button type="button" className="ghost" onClick={() => setAllSince(v => !v)}>{allSince ? 'Less' : `All ${sinceVisit.length}`}</button>}
      </section>}

      {before
        ? <p className="note">Tracked from {day(tracked)}.</p>
        : ['player', 'coach', 'staff'].map(kind => {
          const riot = listed.filter(m => m.kind === kind && !leaving.has(`${kind}|${m.handle.toLowerCase()}`))
            .sort((a, b) => NORMAL.has(b.status) - NORMAL.has(a.status) || (seats.get(a.id)?.seat ?? 99) - (seats.get(b.id)?.seat ?? 99));
          const joining = manual.filter(a => a.move === 'join' && a.kind === kind);
          const list = [...riot, ...joining.map(a => ({ id: `manual-${a.id}`, handle: a.handle, manual: a }))];
          if (!list.length) return null;
          const isSeats = kind === 'player';
          const counts = riot.reduce((out, m) => out.set(m.contractEnd, (out.get(m.contractEnd) ?? 0) + 1), new Map());
          const [commonEnd, commonCount] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0];
          const sameEnd = commonCount > 1 || riot.length === 1 ? commonEnd : undefined;
          return <section key={kind} className="roster-block">
            <header className="lineup-head">
              <h2 className="sum"><b>{list.length}</b><span>{KIND[kind]}</span></h2>
              {sameEnd && <p className="lineup-common" data-due={on === today && endsThisYear(sameEnd)}>Contracts {shortContract(sameEnd)}</p>}
            </header>
            <ul className={isSeats ? 'lineup seats' : 'lineup'} style={isSeats ? { '--n': Math.min(list.length, 6) } : undefined}>
              {list.map(m => m.manual ? <li key={m.id} data-manual={m.manual.basis}>
                <a className="lineup-tile" href={m.manual.sourceUrl ?? undefined} target="_blank" rel="noreferrer">
                  <PersonPhoto handle={m.handle} team={shown.team.name} />
                  <b className="lineup-name">{m.handle}</b>
                  {kind !== 'player' && <small>{title(kind)}</small>}
                  <small className="lineup-flag">{BASIS[m.manual.basis]} {announcedDay(m.manual.announcedOn)}</small>
                </a>
              </li> : <li key={m.id} data-presence={m.presence} data-hot={hot === m.personId}>
                <button type="button" className="lineup-tile" onClick={() => setSelectedId(m.id)} {...hover(m.personId)}>
                  <PersonPhoto handle={m.handle} team={shown.team.name} />
                  <b className="lineup-name">{m.handle}</b>
                  {kind !== 'player' && <small>{title(m.role)}</small>}
                  {isSeats && <small>{since(m)}</small>}
                  {!NORMAL.has(m.status) && <small className="lineup-flag">{title(m.status)}</small>}
                  {m.contractEnd && m.contractEnd !== sameEnd && <small data-due={on === today && endsThisYear(m.contractEnd)}>{shortContract(m.contractEnd)}</small>}
                  {m.presence === 'possible' && <small className="lineup-flag">{possibleNote(m)}</small>}
                </button>
              </li>)}
            </ul>
          </section>;
        })}
      {!before && listed.length === 0 && !manual.some(a => a.move === 'join') && <p className="note">No roster listed on this date.</p>}

      {on === today && shown.announced?.length > 0 && <section className="roster-block">
        <h2 className="sum"><b>{shown.announced.length}</b><span>Pending</span></h2>
        <ul className="change-list">
          {shown.announced.map(a => <li key={a.id}>
            <span className="change-verb" data-verb={a.move === 'join' ? 'Joined' : 'Left'}>{a.move === 'join' ? 'In' : 'Out'}</span>
            <span className="change-who"><PersonPhoto handle={a.handle} team={shown.team.name} size="chip" />{a.handle}</span>
            <span className="change-role">{a.kind === 'player' ? '' : title(a.kind)}</span>
            <span className="change-when">{a.sourceUrl
              ? <a href={a.sourceUrl} target="_blank" rel="noreferrer">{BASIS[a.basis]} {announcedDay(a.announcedOn)}</a>
              : `${BASIS[a.basis]} ${announcedDay(a.announcedOn)}`}</span>
          </li>)}
        </ul>
      </section>}

      {Number.isFinite(tracked) && <section className="roster-block" aria-label="History">
        <h2 className="sum"><span>History</span></h2>
        <RosterTimeline rows={rows} trackedSince={tracked} latestRead={shown.latestRead} reads={shown.reads} bands={bands} at={endOf(on)} selectedId={selectedId}
          onPickDate={t => setOn(isoOf(t))} onSelect={m => setSelectedId(m.id)} hotKey={hot} onHover={setHot} />
      </section>}

      {graph?.teamId === Number(teamId) && <section className="roster-block" aria-label="Connections">
        <header className="lineup-head">
          <h2 className="sum"><span>Connections</span></h2>
          <Link className="team-pill" to={graphPath('team', teamId)}><IconTopologyStar3 size={14} stroke={2} aria-hidden="true" />Graph</Link>
        </header>
        <RosterGraph teamId={Number(teamId)} links={graph.links} />
      </section>}

      {changes.length > 0 && <section className="roster-block">
        <h2 className="sum"><b>{changes.length}</b><span>Changes</span></h2>
        <ul className="change-list">
          {changes.map(({ m, verb, w }) => <li key={`${m.id}-${verb}`} data-hot={hot === m.personId} {...hover(m.personId)}>
            <span className="change-verb" data-verb={verb}>{verb}</span>
            <button type="button" className="change-who" onClick={() => setSelectedId(m.id)}><PersonPhoto handle={m.handle} team={m.team} size="chip" />{m.handle}</button>
            <span className="change-role">{m.kind === 'player' ? '' : title(m.role)}</span>
            <span className="change-when">{windowText(w)}</span>
          </li>)}
        </ul>
      </section>}

      <section className="roster-block">
        <RosterSource sources={shown.sources} now={shown.generatedAt} />
      </section>

      <RosterEvidence membership={selected} sources={shown.sources} from="team" onClose={() => setSelectedId(null)} />
    </>}
  </section>;
}
