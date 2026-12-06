import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconEye, IconEyeOff, IconArrowRight, IconBroadcast } from '@tabler/icons-react';
import GlassSegment from './GlassSegment';
import { logoFor } from '../../lib/orgs';
import { playHome } from '../../lib/playNavigation';
import { dayKey, timeOf, untilOf } from '../../lib/time';

function TeamMini({ team, score, isWinner, isLoser, hidden }) {
  const logo = logoFor(team.tag);
  return (
    <div className="hp-mrow-team" data-win={isWinner || undefined} data-dim={isLoser || undefined}>
      {logo
        ? <img className="hp-mrow-logo" src={logo} alt="" width="20" height="20" loading="lazy" />
        : <span className="hp-mrow-mono" aria-hidden="true">{(team.tag || team.name || '?').slice(0, 3)}</span>}
      <span className="hp-mrow-name">{team.tag || team.name}</span>
      <span className="hp-mrow-full">{team.name && team.name !== team.tag ? team.name : ''}</span>
      <span className="hp-mrow-score">
        {!hidden && score != null ? score : ''}
      </span>
    </div>
  );
}

const shortDate = unix => new Date(unix * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// VLR.gg-style Matches sidebar: Live pinned, Upcoming with countdowns, Results with Spoiler guard.
export default function MatchesRail({ matches, loading, failed, now, eventFilter, onClearEvent, spoilersHidden, onToggleSpoilers }) {
  const [tab, setTab] = useState('upcoming');
  const [revealedIds, setRevealedIds] = useState(() => new Set());
  const [limit, setLimit] = useState(8);

  const scoped = useMemo(() => {
    const list = (matches ?? []).filter(m => m.startsAt && (eventFilter == null || m.eventId === eventFilter.id));
    return list;
  }, [matches, eventFilter]);

  const live = useMemo(
    () => scoped.filter(m => m.status === 'live' || (m.status === 'upcoming' && m.startsAt <= now)).sort((a, b) => a.startsAt - b.startsAt),
    [scoped, now],
  );
  const upcoming = useMemo(
    () => scoped.filter(m => m.status === 'upcoming' && m.startsAt > now).sort((a, b) => a.startsAt - b.startsAt),
    [scoped, now],
  );
  const results = useMemo(
    () => scoped.filter(m => m.status === 'final').sort((a, b) => b.startsAt - a.startsAt),
    [scoped],
  );

  // If no live/upcoming matches exist once loaded, default cleanly to Results so the rail is immediately useful.
  const activeTab = tab === 'upcoming' && !loading && live.length === 0 && upcoming.length === 0 && results.length > 0
    ? 'results'
    : tab;

  const list = activeTab === 'upcoming' ? [...live, ...upcoming] : results;
  const shown = list.slice(0, limit);

  const toggleReveal = id => setRevealedIds(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <section className="hp-panel" id="matches" aria-label="Matches">
      <header className="hp-panel-head">
        <div className="hp-panel-title">
          <h2>Matches</h2>
          {live.length > 0 && (
            <span className="hp-live-pill">
              <IconBroadcast size={12} stroke={2.4} aria-hidden="true" />
              {live.length} live
            </span>
          )}
        </div>
        <button
          type="button"
          className="hp-spoiler-btn"
          aria-pressed={spoilersHidden}
          onClick={onToggleSpoilers}
          title={spoilersHidden ? 'Scores hidden — click to show' : 'Scores visible — click to hide'}
        >
          {spoilersHidden ? <IconEyeOff size={14} stroke={2} aria-hidden="true" /> : <IconEye size={14} stroke={2} aria-hidden="true" />}
          <span>{spoilersHidden ? 'Spoilers off' : 'Spoilers on'}</span>
        </button>
      </header>

      {eventFilter && (
        <div className="hp-filter-chip">
          <span>Filtered: <b>{eventFilter.name}</b></span>
          <button type="button" onClick={onClearEvent}>Clear</button>
        </div>
      )}

      <div className="hp-seg-wrap">
        <GlassSegment value={activeTab} label="Match status" className="hp-gseg-full">
          <button
            type="button"
            role="tab"
            className={`hud-tab${activeTab === 'upcoming' ? ' on' : ''}`}
            aria-selected={activeTab === 'upcoming'}
            onClick={() => { setTab('upcoming'); setLimit(8); }}
          >
            Schedule <b>{live.length + upcoming.length}</b>
          </button>
          <button
            type="button"
            role="tab"
            className={`hud-tab${activeTab === 'results' ? ' on' : ''}`}
            aria-selected={activeTab === 'results'}
            onClick={() => { setTab('results'); setLimit(8); }}
          >
            Results <b>{results.length}</b>
          </button>
        </GlassSegment>
      </div>

      {loading && (
        <div className="hp-skel-list" aria-busy="true" aria-label="Loading matches">
          {[0, 1, 2, 3].map(i => <div key={i} className="hp-skel-row" />)}
        </div>
      )}

      {!loading && failed && (
        <p className="hp-panel-note">Match schedule is unavailable right now.</p>
      )}

      {!loading && !failed && shown.length === 0 && (
        <p className="hp-panel-note">
          {activeTab === 'upcoming' ? 'No upcoming VCT matches scheduled right now.' : 'No completed matches in this view.'}
        </p>
      )}

      {!loading && shown.length > 0 && (
        <ul className="hp-mlist">
          {shown.map(m => {
            const [a, b] = m.teams;
            const isLive = m.status === 'live' || (m.status === 'upcoming' && m.startsAt <= now);
            const isFinal = m.status === 'final';
            const hideScore = isFinal && spoilersHidden && !revealedIds.has(m.matchId);
            const winIdx = isFinal && !hideScore ? (m.winner ?? 0) - 1 : -1;
            const countdown = !isLive && !isFinal ? untilOf(m.startsAt, now) : null;
            return (
              <li key={m.matchId} className="hp-mrow" data-status={isLive ? 'live' : m.status}>
                <div className="hp-mrow-meta">
                  <span className="hp-mrow-ev" title={m.stage ? `${m.eventLabel} — ${m.stage}` : m.eventLabel}>
                    <span>{m.eventLabel}</span>
                    {m.stage && <span className="hp-mrow-stage">{m.stage}</span>}
                  </span>
                  <span className="hp-mrow-time">
                    {isLive && <em className="hp-dot-live">LIVE</em>}
                    {countdown && <span>{countdown}</span>}
                    {!isLive && !countdown && <span>{shortDate(m.startsAt)}</span>}
                    {m.bestOf && <small>Bo{m.bestOf}</small>}
                  </span>
                </div>

                <div className="hp-mrow-body">
                  <div className="hp-mrow-teams">
                    <TeamMini team={a} score={isFinal || isLive ? a.score : null} isWinner={winIdx === 0} isLoser={winIdx === 1} hidden={hideScore} />
                    <TeamMini team={b} score={isFinal || isLive ? b.score : null} isWinner={winIdx === 1} isLoser={winIdx === 0} hidden={hideScore} />
                  </div>

                  <div className="hp-mrow-aside">
                    {hideScore ? (
                      <button type="button" className="hp-peek-btn" onClick={() => toggleReveal(m.matchId)}>
                        Show
                      </button>
                    ) : !isFinal && !isLive ? (
                      <span className="hp-mrow-clock" title={dayKey(m.startsAt)}>{timeOf(m.startsAt)}</span>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {list.length > limit && (
        <button type="button" className="hp-more-btn" onClick={() => setLimit(l => l + 10)}>
          Show more ({list.length - limit} remaining)
        </button>
      )}

      <footer className="hp-panel-foot">
        <Link to={playHome} className="hp-panel-link">
          <span>Full schedule &amp; match calls</span>
          <IconArrowRight size={14} stroke={2} aria-hidden="true" />
        </Link>
      </footer>
    </section>
  );
}
