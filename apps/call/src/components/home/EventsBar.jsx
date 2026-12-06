import { useState } from 'react';
import { IconCalendarEvent, IconBroadcast, IconCheck } from '@tabler/icons-react';

function EventMark({ event }) {
  const [ok, setOk] = useState(true);
  if (!ok || !event.logo) {
    return <span className="hp-ev-fallback" aria-hidden="true">{event.name.slice(0, 2)}</span>;
  }
  return <img className="hp-ev-logo" src={event.logo} alt="" width="24" height="24" onError={() => setOk(false)} />;
}

// Featured tournaments strip (Liquipedia-style) that doubles as a quick filter for the Matches rail.
export default function EventsBar({ events, matches, now, selectedEventId, onSelect }) {
  const cards = events.map(ev => {
    const evMatches = (matches ?? []).filter(m => m.eventId === ev.id);
    const liveCount = evMatches.filter(m => m.status === 'live' || (m.status === 'upcoming' && m.startsAt && m.startsAt <= now)).length;
    const upcomingCount = evMatches.filter(m => m.status === 'upcoming' && m.startsAt && m.startsAt > now).length;
    const finalCount = evMatches.filter(m => m.status === 'final').length;
    const latest = evMatches.reduce((max, m) => Math.max(max, m.startsAt ?? 0), 0);
    const state = liveCount > 0 ? 'live' : upcomingCount > 0 ? 'upcoming' : finalCount > 0 ? 'done' : 'idle';
    return { ...ev, total: evMatches.length, liveCount, upcomingCount, finalCount, latest, state };
  }).filter(ev => ev.total > 0 || matches == null)
    .sort((a, b) => {
      const rank = { live: 0, upcoming: 1, done: 2, idle: 3 };
      return rank[a.state] - rank[b.state] || b.latest - a.latest;
    });

  // If the feed has no matches at all yet, show the premier VCT circuit events quietly.
  const shown = cards.length > 0 ? cards : events.slice(0, 5).map(ev => ({
    ...ev, total: 0, liveCount: 0, upcomingCount: 0, finalCount: 0, state: 'idle',
  }));

  return (
    <section className="hp-events" aria-label="VCT Tournaments">
      <div className="hp-events-head">
        <span className="hp-kicker"><IconCalendarEvent size={14} stroke={2} aria-hidden="true" />VCT Circuit</span>
        {selectedEventId != null && (
          <button type="button" className="hp-text-btn" onClick={() => onSelect(null)}>All events</button>
        )}
      </div>
      <div className="hp-events-strip" role="group" aria-label="Filter matches by tournament">
        {shown.map(ev => {
          const active = selectedEventId === ev.id;
          return (
            <button
              key={ev.id}
              type="button"
              className="hp-ev-pill"
              data-state={ev.state}
              aria-pressed={active}
              style={{ '--ev': ev.color }}
              onClick={() => onSelect(active ? null : ev.id)}
            >
              <EventMark event={ev} />
              <span className="hp-ev-copy">
                <b>{ev.name}</b>
                <small>
                  {ev.state === 'live' && <><IconBroadcast size={11} stroke={2.4} aria-hidden="true" />{ev.liveCount} live</>}
                  {ev.state === 'upcoming' && `${ev.upcomingCount} upcoming`}
                  {ev.state === 'done' && <><IconCheck size={11} stroke={2.4} aria-hidden="true" />{ev.finalCount} results</>}
                  {ev.state === 'idle' && '2026–27 Season'}
                </small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
