const DAY = 86400;

// Shared alumni and former-teammate connections between two teams, derived from
// `/api/roster/v2/teams/:id/graph` link rows.
export function teamConnections(teamAId, teamBId, linksA = [], linksB = [], activeAIds = new Set(), activeBIds = new Set()) {
  const alumniMap = new Map();
  const byPersonA = new Map();
  for (const l of linksA) {
    if (!byPersonA.has(l.personId)) byPersonA.set(l.personId, []);
    byPersonA.get(l.personId).push(l);
    if (l.teamId === teamBId && !alumniMap.has(l.personId)) {
      alumniMap.set(l.personId, {
        personId: l.personId,
        handle: l.handle,
        kind: l.kind,
        onA: activeAIds.has(l.personId),
        onB: activeBIds.has(l.personId),
      });
    }
  }
  const byPersonB = new Map();
  for (const l of linksB) {
    if (!byPersonB.has(l.personId)) byPersonB.set(l.personId, []);
    byPersonB.get(l.personId).push(l);
    if (l.teamId === teamAId && !alumniMap.has(l.personId)) {
      alumniMap.set(l.personId, {
        personId: l.personId,
        handle: l.handle,
        kind: l.kind,
        onA: activeAIds.has(l.personId),
        onB: activeBIds.has(l.personId),
      });
    }
  }
  const alumni = [...alumniMap.values()].sort((x, y) => (Number(y.onA || y.onB) - Number(x.onA || x.onB)) || x.handle.localeCompare(y.handle));

  // Current members on A who overlapped with current members on B on any org.
  const seenPairs = new Set();
  const teammates = [];
  for (const aId of activeAIds) {
    const aStints = byPersonA.get(aId) ?? [];
    for (const bId of activeBIds) {
      if (aId === bId) continue;
      const bStints = byPersonB.get(bId) ?? [];
      for (const sa of aStints) {
        for (const sb of bStints) {
          if (sa.teamId !== sb.teamId) continue;
          const overlap = Math.min(sa.last, sb.last) - Math.max(sa.first, sb.first);
          if (overlap < 0) continue;
          const key = `${aId}:${bId}:${sa.teamId}`;
          if (seenPairs.has(key)) continue;
          seenPairs.add(key);
          teammates.push({
            a: { personId: aId, handle: sa.handle },
            b: { personId: bId, handle: sb.handle },
            teamId: sa.teamId,
            team: sa.team,
          });
        }
      }
    }
  }
  return { alumni, teammates };
}

// Connection check between two players using their `/api/roster/v2/people/:id` memberships.
export function playerConnections(membershipsA = [], membershipsB = []) {
  const teammateOn = [];
  const sharedOrgs = new Map();
  const seenTeammate = new Set();
  const endOfTenure = m => (m.left ? m.left.after : m.lastSeenAt);

  for (const a of membershipsA) {
    for (const b of membershipsB) {
      if (a.teamId !== b.teamId) continue;
      if (!sharedOrgs.has(a.teamId)) sharedOrgs.set(a.teamId, { teamId: a.teamId, team: a.team });
      const aStart = a.joined.by;
      const aEnd = endOfTenure(a);
      const bStart = b.joined.by;
      const bEnd = endOfTenure(b);
      if (Math.min(aEnd, bEnd) >= Math.max(aStart, bStart) && !seenTeammate.has(a.teamId)) {
        seenTeammate.add(a.teamId);
        teammateOn.push({ teamId: a.teamId, team: a.team });
      }
    }
  }
  return { teammateOn, sharedOrgs: [...sharedOrgs.values()] };
}

export function rosterSummary(memberships = [], referenceUnix = Math.floor(Date.now() / 1000)) {
  const players = memberships.filter(m => m.kind === 'player' && (m.presence === 'present' || m.presence === 'possible'));
  const staff = memberships.filter(m => m.kind !== 'player' && (m.presence === 'present' || m.presence === 'possible'));
  const tenures = players.map(m => Math.max(0, referenceUnix - m.joined.by));
  const avgDays = tenures.length ? Math.round(tenures.reduce((s, v) => s + v, 0) / tenures.length / DAY) : null;
  const years = players.map(m => Number(/\d{4}/.exec(m.contractEnd ?? '')?.[0])).filter(Boolean);
  const nextExpiry = years.length ? Math.min(...years) : null;
  const expiringCount = nextExpiry ? years.filter(y => y === nextExpiry).length : 0;
  return { players, staff, avgDays, nextExpiry, expiringCount };
}

export function formatTenure(days) {
  if (days == null) return '—';
  if (days < 45) return `${days}d`;
  const months = Math.round(days / 30.4);
  if (months < 18) return `${months}mo`;
  const yrs = (days / 365.25).toFixed(1).replace(/\.0$/, '');
  return `${yrs}y`;
}

export function shortContract(end) {
  const y = Number(/\d{4}/.exec(end ?? '')?.[0]);
  return y ? `’${String(y).slice(-2)}` : (end ?? '—');
}

// Pick recognizable matchup suggestions from whatever teams exist in the live roster list.
const FAMOUS_PAIRS = [
  ['paper rex', 'rex regum qeon'],
  ['fnatic', 'team heretics'],
  ['sentinels', 'g2'],
  ['drx', 'gen.g'],
  ['edward gaming', 'bilibili'],
  ['loud', 'leviat'],
];

export function teamSuggestions(teams = []) {
  if (teams.length < 2) return [];
  const find = needle => teams.find(t => t.name.toLowerCase().includes(needle) || (t.tag ?? '').toLowerCase() === needle);
  const out = [];
  for (const [aKey, bKey] of FAMOUS_PAIRS) {
    const a = find(aKey);
    const b = find(bKey);
    if (a && b && a.id !== b.id) out.push({ a, b, label: `${a.tag || a.name} vs ${b.tag || b.name}` });
    if (out.length >= 3) break;
  }
  if (out.length === 0) {
    const withPlayers = teams.filter(t => t.players > 0);
    const pool = withPlayers.length >= 2 ? withPlayers : teams;
    out.push({ a: pool[0], b: pool[1], label: `${pool[0].tag || pool[0].name} vs ${pool[1].tag || pool[1].name}` });
  }
  return out;
}

export function playerSuggestions(teams = []) {
  const players = [];
  for (const t of teams) {
    for (const m of t.roster ?? []) {
      if (m.kind === 'player' && m.personId) players.push({ id: m.personId, handle: m.handle, team: t.name, tag: t.tag });
    }
  }
  if (players.length < 2) return [];
  const find = h => players.find(p => p.handle.toLowerCase() === h);
  const famous = [
    ['forsaken', 'something'],
    ['aspas', 'zmjjkk'],
    ['chronicle', 'leo'],
    ['t3xture', 'jemkin'],
    ['zekken', 'jawgemo'],
  ];
  const out = [];
  for (const [aH, bH] of famous) {
    const a = find(aH);
    const b = find(bH);
    if (a && b && a.id !== b.id) out.push({ a, b, label: `${a.handle} vs ${b.handle}` });
    if (out.length >= 3) break;
  }
  if (out.length === 0) {
    out.push({ a: players[0], b: players[1], label: `${players[0].handle} vs ${players[1].handle}` });
  }
  return out;
}
