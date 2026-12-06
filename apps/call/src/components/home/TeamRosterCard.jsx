import { Link } from 'react-router-dom';
import { IconColumns, IconFlask, IconClock, IconArrowUpRight } from '@tabler/icons-react';
import { Crest } from '../Face';
import PersonPhoto from '../PersonPhoto';
import { colorsFor, tagForName } from '../../lib/orgs';
import { personPath, teamPath, title } from '../../lib/roster';

const THIS_YEAR = new Date().getFullYear();
const yearOf = end => Number(/\d{4}/.exec(end ?? '')?.[0]) || null;
const shortYear = end => {
  const y = yearOf(end);
  return y ? `'${String(y).slice(-2)}` : null;
};

function splitRoster(roster = []) {
  const players = roster.filter(m => m.kind === 'player' && !m.leaving);
  const active = players.filter(m => !m.status || m.status.toLowerCase() === 'active');
  const reserves = players.filter(m => m.status && m.status.toLowerCase() !== 'active');
  const staff = roster.filter(m => m.kind !== 'player' && !m.leaving);
  const starters = active.slice(0, 5);
  const extraActive = active.slice(5);
  return { starters, bench: [...extraActive, ...reserves], staff };
}

function PlayerSlot({ member, teamName }) {
  const exp = yearOf(member.contractEnd);
  const endingSoon = exp === THIS_YEAR;
  const tag = member.manual
    ? (member.manual.basis === 'reported' ? 'RPT' : 'NEW')
    : member.status && member.status.toLowerCase() !== 'active'
      ? 'RES'
      : null;

  const content = (
    <>
      <span className="hp-pslot-photo">
        <PersonPhoto handle={member.handle} team={teamName} size="bust" />
        {tag && <em className="hp-pslot-badge" data-kind={tag.toLowerCase()}>{tag}</em>}
      </span>
      <span className="hp-pslot-name" title={member.handle}>{member.handle}</span>
      <span className="hp-pslot-yr" data-due={endingSoon || undefined}>
        {shortYear(member.contractEnd) ?? (member.manual ? 'Pending' : '—')}
      </span>
    </>
  );

  if (member.personId) {
    return (
      <Link
        className="hp-pslot"
        data-manual={member.manual ? member.manual.basis : undefined}
        to={personPath(member)}
      >
        {content}
      </Link>
    );
  }
  return (
    <a
      className="hp-pslot"
      data-manual={member.manual?.basis ?? 'announced'}
      href={member.manual?.sourceUrl ?? undefined}
      target={member.manual?.sourceUrl ? '_blank' : undefined}
      rel={member.manual?.sourceUrl ? 'noreferrer' : undefined}
    >
      {content}
    </a>
  );
}

// OpVAL's signature Team Roster Card: full 5-man visual roster strip, coach line, contract pulse & quick tools.
export function TeamRosterCard({ name, team }) {
  const label = name ?? team.name;
  const tag = team?.tag ?? tagForName(label);
  const teamColor = colorsFor(tag)[0];
  const style = { '--team': teamColor };

  if (!team) {
    return (
      <article className="hp-tcard is-unread" style={style}>
        <div className="hp-tcard-head">
          <span className="hp-tcard-id">
            <Crest name={label} size={32} />
            <span className="hp-tcard-title">
              <b>{label}</b>
              {tag && <small>{tag}</small>}
            </span>
          </span>
        </div>
        <p className="hp-tcard-empty">Not in Riot’s contract database yet.</p>
      </article>
    );
  }

  const hasRoster = Array.isArray(team.roster) && team.roster.length > 0;
  const { starters, bench, staff } = splitRoster(team.roster);
  const headCoach = staff.find(s => /head/i.test(s.role ?? '')) ?? staff[0] ?? null;
  const otherStaffCount = Math.max(0, staff.length - (headCoach ? 1 : 0));
  const expiringCount = starters.filter(m => yearOf(m.contractEnd) === THIS_YEAR).length;
  const path = teamPath(team);

  return (
    <article className="hp-tcard" style={style}>
      <header className="hp-tcard-head">
        <Link className="hp-tcard-id" to={path}>
          <Crest name={label} size={32} />
          <span className="hp-tcard-title">
            <b>{label}</b>
            {tag && <small><span>{tag}</span></small>}
          </span>
          <span className="hp-tcard-count" aria-label={`${team.players} players${team.staff ? `, ${team.staff} staff` : ''}`}>
            {team.players}P{team.staff > 0 ? ` / ${team.staff}S` : ''}
          </span>
          <IconArrowUpRight size={15} stroke={2} className="hp-tcard-go" aria-hidden="true" />
        </Link>
      </header>

      {hasRoster ? (
        <>
          <div className="hp-tcard-roster" style={{ '--cols': Math.max(starters.length, 5) }}>
            {starters.map(m => (
              <PlayerSlot key={m.personId ?? m.id} member={m} teamName={label} />
            ))}
            {starters.length < 5 && Array.from({ length: 5 - starters.length }, (_, i) => (
              <span key={`open-${i}`} className="hp-pslot is-open" aria-label="Open roster slot">
                <span className="hp-pslot-empty">—</span>
                <span className="hp-pslot-name">Open</span>
                <span className="hp-pslot-yr">&nbsp;</span>
              </span>
            ))}
          </div>

          {bench.length > 0 && (
            <div className="hp-tcard-sub">
              {bench.map(m => (
                <Link key={m.personId ?? m.id} className="hp-sub-chip" to={m.personId ? personPath(m) : path}>
                  <em>{m.status && m.status.toLowerCase() !== 'active' ? title(m.status) : '6th'}</em>
                  <span>{m.handle}</span>
                </Link>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="hp-tcard-fallback">
          {team.players || team.staff ? (
            <span className="hp-tcard-fallback-counts">
              <span><b>{team.players}</b> players</span>
              {team.staff > 0 && <span><b>{team.staff}</b> staff</span>}
            </span>
          ) : (
            <span>Nobody listed in the latest read</span>
          )}
        </div>
      )}

      <footer className="hp-tcard-foot">
        <div className="hp-tcard-coach">
          {headCoach && (
            <>
              <span className="hp-coach-k">HC</span>
              {headCoach.personId
                ? <Link to={personPath(headCoach)}>{headCoach.handle}</Link>
                : <span>{headCoach.handle}</span>}
              {otherStaffCount > 0 && <small>+{otherStaffCount}</small>}
            </>
          )}
          {expiringCount > 0 && (
            <span className="hp-exp-note" title={`${expiringCount} starter contract(s) end in ${THIS_YEAR}`}>
              {expiringCount} exp ’{String(THIS_YEAR).slice(-2)}
            </span>
          )}
        </div>

        <div className="hp-tcard-actions">
          <Link to={path} className="hp-act" title="Full roster & timeline" aria-label={`${label} timeline`}>
            <IconClock size={14} stroke={2} aria-hidden="true" /><span>Roster</span>
          </Link>
          <Link to={`/compare?a=${team.id}&b=${team.id}`} className="hp-act" title="Compare eras" aria-label={`Compare ${label}`}>
            <IconColumns size={14} stroke={2} aria-hidden="true" />
          </Link>
          <Link to={`/sandbox?from=${team.id}`} className="hp-act" title="Open in Sandbox" aria-label={`Open ${label} in Sandbox`}>
            <IconFlask size={14} stroke={2} aria-hidden="true" />
          </Link>
        </div>
      </footer>
    </article>
  );
}

// Dense Liquipedia-style comparison table view for scanning an entire league at once.
export function TeamRosterTable({ partners }) {
  return (
    <div className="hp-table-wrap">
      <table className="hp-table">
        <thead>
          <tr>
            <th scope="col">Team</th>
            <th scope="col">Active Roster</th>
            <th scope="col">Coach</th>
            <th scope="col" className="is-num">Exp ’{String(THIS_YEAR).slice(-2)}</th>
            <th scope="col" className="is-right">Tools</th>
          </tr>
        </thead>
        <tbody>
          {partners.map(({ name, team }) => {
            const label = name ?? team.name;
            const tag = team?.tag ?? tagForName(label);
            const color = colorsFor(tag)[0];
            if (!team) {
              return (
                <tr key={label} className="is-unread">
                  <td>
                    <span className="hp-tbl-team" style={{ '--team': color }}>
                      <Crest name={label} size={22} />
                      <b>{label}</b>
                    </span>
                  </td>
                  <td colSpan={4} className="hp-tbl-muted">Not in Riot’s contract database yet</td>
                </tr>
              );
            }
            const { starters, bench, staff } = splitRoster(team.roster);
            const headCoach = staff.find(s => /head/i.test(s.role ?? '')) ?? staff[0] ?? null;
            const expiring = starters.filter(m => yearOf(m.contractEnd) === THIS_YEAR).length;
            const path = teamPath(team);
            return (
              <tr key={team.id}>
                <td>
                  <Link className="hp-tbl-team" to={path} style={{ '--team': color }}>
                    <Crest name={label} size={22} />
                    <span>
                      <b>{label}</b>
                      {tag && <small>{tag}</small>}
                    </span>
                  </Link>
                </td>
                <td>
                  <div className="hp-tbl-lineup">
                    {starters.length > 0 ? starters.map(m => (
                      m.personId ? (
                        <Link key={m.personId} className="hp-tbl-player" to={personPath(m)} data-due={yearOf(m.contractEnd) === THIS_YEAR || undefined}>
                          <PersonPhoto handle={m.handle} team={label} size="chip" />
                          <span>{m.handle}</span>
                        </Link>
                      ) : (
                        <span key={m.id} className="hp-tbl-player is-manual">{m.handle}</span>
                      )
                    )) : <span className="hp-tbl-muted">{team.players} listed</span>}
                    {bench.length > 0 && <span className="hp-tbl-more">+{bench.length}</span>}
                  </div>
                </td>
                <td className="hp-tbl-coach">
                  {headCoach ? (
                    headCoach.personId
                      ? <Link to={personPath(headCoach)}>{headCoach.handle}</Link>
                      : headCoach.handle
                  ) : <span className="hp-tbl-muted">—</span>}
                </td>
                <td className="is-num">
                  <span className="hp-tbl-exp" data-due={expiring > 0 || undefined}>{expiring || '—'}</span>
                </td>
                <td className="is-right">
                  <span className="hp-tbl-tools">
                    <Link to={`/compare?a=${team.id}&b=${team.id}`} className="hp-act" aria-label={`Compare ${label}`} title="Compare">
                      <IconColumns size={14} stroke={2} aria-hidden="true" />
                    </Link>
                    <Link to={`/sandbox?from=${team.id}`} className="hp-act" aria-label={`Sandbox ${label}`} title="Sandbox">
                      <IconFlask size={14} stroke={2} aria-hidden="true" />
                    </Link>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
