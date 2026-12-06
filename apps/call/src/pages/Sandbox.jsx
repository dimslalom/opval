import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IconPlus, IconSearch } from '@tabler/icons-react';
import { Crest } from '../components/Face';
import PersonPhoto from '../components/PersonPhoto';
import GlassSegment from '../components/home/GlassSegment';
import { teamPath, title, useRoster } from '../lib/roster';
import { STARTERS, blankDraft, checkLineup, diffFromBase } from '../lib/sandbox';
import { loadDrafts, newId, saveDrafts } from '../lib/drafts';
import { useSession } from '../lib/sessionContext';
import { createShare, draftFrom, isDirty, saveDraft } from '../lib/workspaces';

function lineupFromTeam(data) {
  const leaving = new Set(data.announced.filter(a => a.move === 'leave').map(a => `${a.kind}|${a.handle.toLowerCase()}`));
  const now = m => ({ teamId: data.team.id, team: data.team.name, status: m.status, contractEnd: m.contractEnd });
  const pick = kind => [
    ...data.memberships.filter(m => m.kind === kind && ['present', 'possible'].includes(m.presence) && !leaving.has(`${kind}|${m.handle.toLowerCase()}`))
      .map(m => ({ handle: m.handle, personId: m.personId, now: now(m) })),
    ...data.announced.filter(a => a.move === 'join' && a.kind === kind).map(a => ({ handle: a.handle, personId: null, now: null, manual: `${title(a.basis)} (${data.team.name})` })),
  ];
  return { players: pick('player'), staff: [...pick('coach'), ...pick('staff')] };
}

function Search({ onPick, label }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState({ q: '', people: [] });
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => fetch(`/api/roster/v2/people?q=${encodeURIComponent(query)}`, { signal: controller.signal })
      .then(r => r.json()).then(d => setFound({ q: query, people: d.people }), () => {}), 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q]);
  const people = found.q === q.trim() ? found.people : [];
  return <div className="sandbox-search">
    <input className="roster-search" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Add player or coach…" aria-label={label} />
    {people.length > 0 && <ul className="sandbox-results">
      {people.map(p => <li key={p.id}><button type="button" onClick={() => { onPick({ handle: p.handle, personId: p.id, now: p.now }); setQ(''); }}>
        <PersonPhoto handle={p.handle} team={p.now?.team} size="chip" /><b>{p.handle}</b><small>{p.now ? p.now.team : 'Free agent'}</small>
      </button></li>)}
    </ul>}
  </div>;
}

function CloudBar({ draft, onSaved }) {
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [copied, setCopied] = useState(false);
  if (!session?.user) return <p className="note sandbox-cloud">Sign in to save or share.</p>;

  const run = fn => async () => {
    setBusy(true); setMsg(null); setCopied(false);
    try { await fn(); } catch (e) {
      if (e.status === 409 && e.data?.current) setMsg({ conflict: e.data.current });
      else setMsg({ error: e.message });
    }
    setBusy(false);
  };
  const save = run(async () => onSaved(await saveDraft(draft)));
  const share = run(async () => {
    const saved = isDirty(draft) ? await saveDraft(draft) : draft;
    if (saved !== draft) onSaved(saved);
    const { share: made } = await createShare(saved.cloud.id);
    setMsg({ link: `${window.location.origin}${made.path}` });
  });
  const keepTheirs = () => { onSaved(draftFrom(msg.conflict, draft.id), true); setMsg(null); };
  const keepMineAsCopy = run(async () => onSaved(await saveDraft({ ...draft, cloud: undefined, name: `${draft.name} (copy)` }), true));
  const copy = () => navigator.clipboard?.writeText(msg.link).then(() => setCopied(true), () => {});

  return <div className="sandbox-cloud">
    <div className="sandbox-actions">
      <button type="button" className="team-pill" onClick={save} disabled={busy || !isDirty(draft)}>{!draft.cloud ? 'Save' : isDirty(draft) ? 'Save' : 'Saved'}</button>
      <button type="button" className="team-pill" onClick={share} disabled={busy}>Share</button>
      <Link className="ghost" to="/saved">Saved</Link>
    </div>
    {msg?.error && <p className="error" role="alert">{msg.error}</p>}
    {msg?.conflict && <div className="sandbox-conflict" role="alert">
      <p>Updated on another device.</p>
      <div className="sandbox-actions">
        <button type="button" className="team-pill" onClick={keepTheirs}>Load saved</button>
        <button type="button" className="team-pill" onClick={keepMineAsCopy} disabled={busy}>Save as copy</button>
      </div>
    </div>}
    {msg?.link && <div className="sandbox-link">
      <input readOnly value={msg.link} aria-label="Share link" onFocus={e => e.target.select()} />
      <button type="button" className="team-pill" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </div>}
  </div>;
}

function ForkTeamInput({ teams, onPick }) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return [];
    return teams
      .filter(t => `${t.name} ${t.tag ?? ''} ${t.league ?? ''}`.toLowerCase().includes(q))
      .slice(0, 7);
  }, [q, teams]);

  return (
    <div className="cmp-slot cmp-slot-input">
      <IconSearch size={15} stroke={2} className="cmp-slot-icon" aria-hidden="true" />
      <input
        type="search"
        value={query}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 140)}
        onChange={e => setQuery(e.target.value)}
        placeholder="Fork an existing team…"
        aria-label="Fork an existing team"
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

export default function Sandbox() {
  const [params, setParams] = useSearchParams();
  const session = useSession();
  const [drafts, setDrafts] = useState(loadDrafts);
  const [history, setHistory] = useState({ past: [], future: [] });
  const [target, setTarget] = useState({ zone: 'starters', index: null });
  const [error, setError] = useState('');
  const draft = drafts.find(d => d.id === params.get('draft')) ?? null;
  const { data: teamList } = useRoster(!draft ? '/api/roster/v2/teams' : null);
  const teams = useMemo(() => teamList?.teams ?? [], [teamList]);

  const store = list => { setDrafts(list); saveDrafts(list); };
  const open = id => { setParams({ draft: id }, { replace: false }); setHistory({ past: [], future: [] }); };
  const replace = next => store(drafts.map(d => (d.id === next.id ? { ...next, updatedAt: Date.now() } : d)));
  const change = fn => {
    const next = fn(draft);
    setHistory(h => ({ past: [...h.past, draft].slice(-50), future: [] }));
    replace(next);
  };

  const from = params.get('from');
  useEffect(() => {
    if (!from) return undefined;
    const controller = new AbortController();
    fetch(`/api/roster/v2/teams/${encodeURIComponent(from)}`, { signal: controller.signal })
      .then(r => { if (!r.ok) throw new Error('Team not found.'); return r.json(); })
      .then(data => {
        const { players, staff } = lineupFromTeam(data);
        const d = { ...blankDraft(newId(), `${data.team.name}`), baseTeamId: data.team.id, baseTeam: data.team.name,
          base: [...players, ...staff], starters: [...players.slice(0, STARTERS), ...Array(STARTERS).fill(null)].slice(0, STARTERS),
          bench: players.slice(STARTERS), staff };
        const list = [d, ...loadDrafts()];
        setDrafts(list); saveDrafts(list);
        setParams({ draft: d.id }, { replace: true });
      }, e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => controller.abort();
  }, [from, setParams]);

  const check = draft ? checkLineup(draft) : null;
  const diff = draft?.baseTeamId ? diffFromBase(draft, draft.base) : null;

  const place = slot => change(d => {
    if (target.zone === 'starters') {
      const i = target.index ?? d.starters.findIndex(s => !s);
      if (i === -1) return { ...d, bench: [...d.bench, slot] };
      const starters = [...d.starters]; starters[i] = slot;
      return { ...d, starters };
    }
    return { ...d, [target.zone]: [...d[target.zone], slot] };
  });
  const removeAt = (zone, i) => change(d => (zone === 'starters'
    ? { ...d, starters: d.starters.map((s, j) => (j === i ? null : s)) }
    : { ...d, [zone]: d[zone].filter((_, j) => j !== i) }));
  const undo = () => { const prev = history.past.at(-1); if (!prev) return; setHistory(h => ({ past: h.past.slice(0, -1), future: [draft, ...h.future] })); replace(prev); };
  const redo = () => { const next = history.future[0]; if (!next) return; setHistory(h => ({ past: [...h.past, draft], future: h.future.slice(1) })); replace(next); };
  const saved = (next, whole = false) => {
    const list = loadDrafts().map(d => (d.id !== next.id ? d : !whole && d.updatedAt > next.cloud.savedAt ? { ...d, cloud: next.cloud } : next));
    setDrafts(list); saveDrafts(list);
  };
  const duplicate = () => { const copy = { ...draft, id: newId(), name: `${draft.name} (copy)`, cloud: undefined }; store([copy, ...drafts]); open(copy.id); };
  const remove = () => { store(drafts.filter(d => d.id !== draft.id)); setParams({}); };
  const blank = () => { const d = blankDraft(newId()); store([d, ...drafts]); open(d.id); };

  const tile = (slot, zone, i) => <li key={`${zone}-${i}`} data-target={target.zone === zone && target.index === i}>
    {slot ? <div className="lineup-tile sandbox-tile">
      <PersonPhoto handle={slot.handle} team={slot.now?.team} />
      <b className="lineup-name">{slot.handle}</b>
      <small>{slot.manual ?? (slot.now ? slot.now.team : 'Free agent')}</small>
      <button type="button" className="ghost" onClick={() => removeAt(zone, i)} aria-label={`Remove ${slot.handle}`}>Remove</button>
    </div> : <button type="button" className="lineup-tile sandbox-empty" onClick={() => setTarget({ zone, index: i })}>
      <span>Open</span>
    </button>}
  </li>;

  if (!draft) {
    return (
      <section className="stage-center sandbox-stage">
        <div className="stage-head">
          <h1>Sandbox</h1>
          <p className="stage-sub">Test roster moves, check VCT rules, and share custom lineups.</p>
        </div>

        <div className="sandbox-dock">
          <ForkTeamInput teams={teams} onPick={t => setParams({ from: String(t.id) }, { replace: true })} />
          <button type="button" className="sandbox-start-btn" onClick={blank}>
            <IconPlus size={15} stroke={2.4} aria-hidden="true" />Start blank
          </button>
        </div>

        {from && !error && <p className="stage-hint">Loading team roster…</p>}
        {error && <p className="error" role="alert">{error}</p>}

        {drafts.length > 0 && (
          <div className="stage-section">
            <span className="stage-kicker">Continue drafting</span>
            <div className="stage-chips">
              {drafts.map(d => (
                <button key={d.id} type="button" className="team-pill" onClick={() => open(d.id)}>
                  {d.baseTeam && <Crest name={d.baseTeam} size={16} />}
                  <span>{d.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {session?.user && (
          <Link className="ghost stage-foot-link" to="/saved">View saved lineups</Link>
        )}
      </section>
    );
  }

  return <section className="roster-page sandbox">
    <h1>Sandbox</h1>
    {error && <p className="error" role="alert">{error}</p>}

    <div className="sandbox-drafts">
      {drafts.map(d => <button key={d.id} type="button" className={d.id === draft?.id ? 'primary' : 'team-pill'} onClick={() => open(d.id)}>{d.name}</button>)}
      <button type="button" className="team-pill" onClick={blank}>+ New lineup</button>
    </div>

    {draft && <>
      <div className="sandbox-head">
        <input className="sandbox-name" value={draft.name} aria-label="Lineup name" onChange={e => replace({ ...draft, name: e.target.value.slice(0, 60) })} />
        {draft.baseTeamId && <p className="team-meta"><Link to={teamPath({ id: draft.baseTeamId, name: draft.baseTeam })}><Crest name={draft.baseTeam} size={18} /> {draft.baseTeam}</Link></p>}
        <div className="sandbox-actions">
          <button type="button" className="team-pill" onClick={undo} disabled={!history.past.length}>Undo</button>
          <button type="button" className="team-pill" onClick={redo} disabled={!history.future.length}>Redo</button>
          <button type="button" className="team-pill" onClick={duplicate}>Copy</button>
          <button type="button" className="ghost" onClick={remove}>Delete</button>
        </div>
        <CloudBar key={draft.id} draft={draft} onSaved={saved} />
      </div>

      <section className="roster-block">
        <h2 className="sum"><b>{draft.starters.filter(Boolean).length}</b><span>/ {STARTERS} Starters</span></h2>
        <ul className="lineup seats" style={{ '--n': STARTERS }}>{draft.starters.map((s, i) => tile(s, 'starters', i))}</ul>
      </section>
      {['bench', 'staff'].map(zone => draft[zone].length > 0 && <section key={zone} className="roster-block">
        <h2 className="sum"><b>{draft[zone].length}</b><span>{title(zone)}</span></h2>
        <ul className="lineup">{draft[zone].map((s, i) => tile(s, zone, i))}</ul>
      </section>)}

      <section className="roster-block">
        <GlassSegment value={target.zone} role="group" label="Add to" className="hp-gseg-sandbox">
          {[['starters', 'Starter'], ['bench', 'Bench'], ['staff', 'Staff']].map(([zone, label]) =>
            <button key={zone} type="button" className={`hud-tab${target.zone === zone ? ' on' : ''}`} aria-pressed={target.zone === zone}
              onClick={() => setTarget({ zone, index: null })}>{label}</button>)}
        </GlassSegment>
        <Search label="Add a person" onPick={place} />
      </section>

      {(check.errors.length > 0 || check.warnings.length > 0) && <section className="roster-block sandbox-checks" aria-live="polite">
        <h2 className="sum"><span>Checks</span></h2>
        <ul>
          {check.errors.map(e => <li key={e} data-level="error">{e}</li>)}
          {check.warnings.map(w => <li key={w.text} data-level="warning">{w.text}</li>)}
        </ul>
      </section>}

      {diff && (diff.added.length > 0 || diff.removed.length > 0) && <section className="roster-block">
        <h2 className="sum"><span>vs {draft.baseTeam}</span></h2>
        <ul className="change-list">
          {diff.added.map(s => <li key={`in-${s.handle}`}><span className="change-verb" data-verb="Joined">In</span><span className="change-who"><PersonPhoto handle={s.handle} team={s.now?.team} size="chip" />{s.handle}</span><span className="change-role" /><span className="change-when">{s.now ? s.now.team : ''}</span></li>)}
          {diff.removed.map(s => <li key={`out-${s.handle}`}><span className="change-verb" data-verb="Left">Out</span><span className="change-who"><PersonPhoto handle={s.handle} team={draft.baseTeam} size="chip" />{s.handle}</span><span className="change-role" /><span className="change-when" /></li>)}
        </ul>
      </section>}
    </>}
  </section>;
}
