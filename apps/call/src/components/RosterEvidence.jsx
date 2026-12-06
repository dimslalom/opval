import { Link } from 'react-router-dom';
import Sheet from './Sheet';
import { rosterDay as day } from '../lib/time';
import { PRECISION, PRESENCE, personPath, teamPath, title, windowText } from '../lib/roster';

// What one tenure rests on: the source, the reads that bound it, and what that means for the
// selected date. Opened from the timeline, the lineup or the change list.
export default function RosterEvidence({ membership: m, sources, onClose, from }) {
  const source = m && sources.find(s => s.id === m.sourceId);
  return <Sheet open={Boolean(m)} onClose={onClose} title={m ? m.handle : 'Evidence'}>
    {m && <div className="evidence">
      <p className="evidence-presence" data-presence={m.presence}>{PRESENCE[m.presence]}</p>
      <dl>
        <div><dt>Team</dt><dd>{from === 'team' ? m.team : <Link to={teamPath(m)} onClick={onClose}>{m.team}</Link>}</dd></div>
        <div><dt>Role</dt><dd>{title(m.role)}</dd></div>
        <div><dt>Status</dt><dd>{title(m.status)}</dd></div>
        <div><dt>Contract</dt><dd>{m.contractEnd ?? '—'}{m.contractPrecision && <small>{PRECISION[m.contractPrecision]}</small>}</dd></div>
        <div><dt>Joined</dt><dd>{windowText(m.joined)}</dd></div>
        <div><dt>{m.left ? 'Last seen' : 'Latest read'}</dt><dd>{day(m.lastSeenAt)}</dd></div>
        {m.left && <div><dt>Left</dt><dd>{windowText(m.left)}</dd></div>}
        <div><dt>Source</dt><dd>{source ? <a href={source.url} target="_blank" rel="noreferrer">{source.name}</a> : m.sourceId}</dd></div>
      </dl>
      {from !== 'person' && <Link className="secondary evidence-link" to={personPath(m)} onClick={onClose}>{m.handle}</Link>}
    </div>}
  </Sheet>;
}
