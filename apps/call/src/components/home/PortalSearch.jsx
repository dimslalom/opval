import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { IconSearch, IconX, IconArrowUpRight } from '@tabler/icons-react';
import { useGlass } from '../../lib/glass';
import { Crest } from '../Face';
import PersonPhoto from '../PersonPhoto';
import { personPath, teamPath, title } from '../../lib/roster';

// Unified VLR/Liquipedia-style search across both teams (instant) and players (/api/roster/v2/people).
export default function PortalSearch({ query, onChange, teams }) {
  const inputRef = useRef(null);
  const wrapRef = useRef(null);
  const popRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [peopleState, setPeopleState] = useState({ q: '', list: [] });

  const q = query.trim();
  const qLower = q.toLowerCase();
  const showPanel = open && q.length >= 1;
  useGlass(popRef, { bezel: 18, scale: 36, blur: 1.5, chroma: 0.22, saturate: 1.6 }, showPanel);

  // Keyboard shortcut: `/` focuses search instantly; Escape clears and closes.
  useEffect(() => {
    const onKey = e => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape' && document.activeElement === inputRef.current) {
        if (q) onChange('');
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [q, onChange]);

  // Close dropdown on outside click.
  useEffect(() => {
    const onDown = e => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, []);

  // Debounced player search against /api/roster/v2/people.
  useEffect(() => {
    if (q.length < 2) return undefined;
    const controller = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/roster/v2/people?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then(r => (r.ok ? r.json() : { people: [] }))
        .then(res => setPeopleState({ q, list: res.people ?? [] }))
        .catch(err => {
          if (err.name !== 'AbortError') setPeopleState({ q, list: [] });
        });
    }, 160);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [q]);

  const people = q.length >= 2 && peopleState.q === q ? peopleState.list : [];
  const searchingPeople = q.length >= 2 && peopleState.q !== q;

  const matchingTeams = q
    ? (teams ?? []).filter(t => {
      const rosterText = (t.roster ?? []).map(m => m.handle).join(' ');
      return `${t.name} ${t.tag ?? ''} ${t.league ?? ''} ${rosterText}`.toLowerCase().includes(qLower);
    }).slice(0, 6)
    : [];

  return (
    <div className="hp-search" ref={wrapRef}>
      <div className="hp-search-box">
        <IconSearch size={17} stroke={2} className="hp-search-ico" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={e => { onChange(e.target.value); setOpen(true); }}
          placeholder="Search teams, players, or rosters…"
          aria-label="Search teams and players"
          aria-expanded={showPanel}
          aria-controls="hp-search-results"
          autoComplete="off"
          spellCheck="false"
        />
        {q ? (
          <button
            type="button"
            className="hp-search-clear"
            aria-label="Clear search"
            onClick={() => { onChange(''); inputRef.current?.focus(); }}
          >
            <IconX size={15} stroke={2.2} aria-hidden="true" />
          </button>
        ) : (
          <kbd className="hp-search-kbd" aria-hidden="true">/</kbd>
        )}
      </div>

      {showPanel && (
        <div ref={popRef} id="hp-search-results" className="hp-search-pop" role="region" aria-label="Search results">
          {matchingTeams.length > 0 && (
            <div className="hp-search-group">
              <div className="hp-search-label">Teams</div>
              <ul>
                {matchingTeams.map(t => (
                  <li key={t.id}>
                    <Link className="hp-search-row" to={teamPath(t)} onClick={() => setOpen(false)}>
                      <Crest name={t.name} size={22} />
                      <span className="hp-search-main">
                        <b>{t.name}</b>
                        <small><span>{t.league}</span>{t.tag && <span>{t.tag}</span>}</small>
                      </span>
                      <span className="hp-search-meta">{t.players}P{t.staff ? ` ${t.staff}S` : ''}</span>
                      <IconArrowUpRight size={14} stroke={2} className="hp-search-arrow" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {q.length >= 2 && (
            <div className="hp-search-group">
              <div className="hp-search-label">
                <span>Players &amp; Staff</span>
                {searchingPeople && <span className="hp-search-busy">Searching…</span>}
              </div>
              {people.length > 0 ? (
                <ul>
                  {people.slice(0, 8).map(p => (
                    <li key={p.id}>
                      <Link className="hp-search-row" to={personPath(p)} onClick={() => setOpen(false)}>
                        <PersonPhoto handle={p.handle} team={p.now?.team} size="chip" />
                        <span className="hp-search-main">
                          <b>{p.handle}</b>
                          <small>
                            {p.now ? <><span>{p.now.team}</span>{p.now.kind !== 'player' && <span>{title(p.now.kind)}</span>}</> : 'Not on a tracked roster'}
                          </small>
                        </span>
                        {p.now && <Crest name={p.now.team} size={18} />}
                        <IconArrowUpRight size={14} stroke={2} className="hp-search-arrow" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : !searchingPeople && (
                <p className="hp-search-empty">No players matching “{q}”.</p>
              )}
            </div>
          )}

          {matchingTeams.length === 0 && (q.length < 2 || (!searchingPeople && people.length === 0)) && (
            <p className="hp-search-empty">No teams or players found for “{q}”.</p>
          )}
        </div>
      )}
    </div>
  );
}
