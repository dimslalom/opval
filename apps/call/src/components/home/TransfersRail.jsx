import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconArrowRight } from '@tabler/icons-react';
import GlassSegment from './GlassSegment';
import { Crest } from '../Face';
import PersonPhoto from '../PersonPhoto';
import { personPath, teamPath, title, windowText } from '../../lib/roster';

const announcedShort = iso => {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

// Liquipedia-style Transfers & Roster Changes sidebar. Separates pending announced/reported moves
// from Riot-confirmed changes so evidence status is always explicit.
export default function TransfersRail({ changes, announced, activeLeague, activeLeagueLabel, loading }) {
  const [scope, setScope] = useState('all');
  const [limit, setLimit] = useState(10);

  const canFilterLeague = Boolean(activeLeague && activeLeague !== 'ALL');
  const effectiveScope = canFilterLeague ? scope : 'all';

  const pending = useMemo(
    () => (announced ?? []).filter(a => effectiveScope === 'all' || a.league === activeLeague),
    [announced, effectiveScope, activeLeague],
  );
  const confirmed = useMemo(
    () => (changes ?? []).filter(c => effectiveScope === 'all' || c.league === activeLeague),
    [changes, effectiveScope, activeLeague],
  );

  return (
    <section className="hp-panel" id="transfers" aria-label="Roster transfers">
      <header className="hp-panel-head">
        <div className="hp-panel-title">
          <h2>Transfers</h2>
          {confirmed.length > 0 && <span className="hp-count-tag">{confirmed.length}</span>}
        </div>
        {canFilterLeague && (
          <GlassSegment value={effectiveScope} role="group" label="Transfer region scope" className="hp-gseg-mini">
            <button type="button" className={`hud-tab${effectiveScope === 'all' ? ' on' : ''}`} aria-pressed={effectiveScope === 'all'} onClick={() => setScope('all')}>All</button>
            <button type="button" className={`hud-tab${effectiveScope === 'league' ? ' on' : ''}`} aria-pressed={effectiveScope === 'league'} onClick={() => setScope('league')}>{activeLeagueLabel}</button>
          </GlassSegment>
        )}
      </header>

      {pending.length > 0 && (
        <div className="hp-pending-group">
          <div className="hp-subhead">Pending Riot registration</div>
          <ul className="hp-tlist">
            {pending.slice(0, 6).map(a => (
              <li key={`ann-${a.id}`} className="hp-trow is-pending">
                <span className="hp-verb" data-verb={a.basis === 'reported' ? 'rpt' : a.move}>
                  {a.basis === 'reported' ? 'RPT' : a.move === 'join' ? 'IN' : 'OUT'}
                </span>
                <PersonPhoto handle={a.handle} team={a.team} size="chip" />
                <div className="hp-trow-body">
                  <span className="hp-trow-who">
                    {a.sourceUrl
                      ? <a href={a.sourceUrl} target="_blank" rel="noreferrer">{a.handle}</a>
                      : <b>{a.handle}</b>}
                    {a.kind !== 'player' && <small>{title(a.kind)}</small>}
                  </span>
                  <Link className="hp-trow-team" to={teamPath(a)}>
                    <Crest name={a.team} size={15} />
                    <span>{a.team}</span>
                  </Link>
                </div>
                <span className="hp-trow-when">{announcedShort(a.announcedOn)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading && (
        <div className="hp-skel-list" aria-busy="true" aria-label="Loading transfers">
          {[0, 1, 2, 3, 4].map(i => <div key={i} className="hp-skel-row is-thin" />)}
        </div>
      )}

      {!loading && confirmed.length === 0 && pending.length === 0 && (
        <p className="hp-panel-note">No recent roster moves recorded for this region yet.</p>
      )}

      {!loading && confirmed.length > 0 && (
        <ul className="hp-tlist">
          {confirmed.slice(0, limit).map(c => (
            <li key={`${c.id}-${c.type}`} className="hp-trow">
              <span className="hp-verb" data-verb={c.type === 'joined' ? 'join' : 'leave'}>
                {c.type === 'joined' ? 'IN' : 'OUT'}
              </span>
              <PersonPhoto handle={c.handle} team={c.team} size="chip" />
              <div className="hp-trow-body">
                <span className="hp-trow-who">
                  <Link to={personPath(c)}>{c.handle}</Link>
                  {c.kind !== 'player' && <small>{title(c.role ?? c.kind)}</small>}
                </span>
                <Link className="hp-trow-team" to={teamPath(c)}>
                  <Crest name={c.team} size={15} />
                  <span>{c.team}</span>
                </Link>
              </div>
              <span className="hp-trow-when">{windowText(c.window)}</span>
            </li>
          ))}
        </ul>
      )}

      {confirmed.length > limit && (
        <button type="button" className="hp-more-btn" onClick={() => setLimit(l => l + 12)}>
          Show more moves ({confirmed.length - limit} remaining)
        </button>
      )}

      <footer className="hp-panel-foot">
        <Link to="/graph" className="hp-panel-link">
          <span>Explore player connections graph</span>
          <IconArrowRight size={14} stroke={2} aria-hidden="true" />
        </Link>
      </footer>
    </section>
  );
}
