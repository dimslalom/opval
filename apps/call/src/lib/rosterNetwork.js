export const REGION_COLORS = {
  AMERICAS: '#ff8b83',
  EMEA: '#90baff',
  PACIFIC: '#73dac4',
  CN: '#f6c878',
};

export const LEAGUE_ORDER = ['AMERICAS', 'EMEA', 'PACIFIC', 'CN'];

export const regionLabel = league => ({ AMERICAS: 'Americas', PACIFIC: 'Pacific', CN: 'China' })[league] ?? league;
export const graphPath = (type, id) => `/graph?focus=${type}-${id}`;
export const otherEnd = (edge, key) => (edge.team === key ? edge.player : edge.team);

const normName = value => String(value ?? '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

// Known same-league VCT org rebrands and tag variants that Riot GCD lists under separate rows.
// Keyed by `${league}|${normName(name)}` -> canonical org bucket key + preferred short tag.
const ORG_REBRANDS = {
  'AMERICAS|kru esports': { bucket: 'kru', tag: 'KRÜ' },
  'AMERICAS|kru visa': { bucket: 'kru', tag: 'KRÜ' },
  'EMEA|giants': { bucket: 'giantx', tag: 'GX' },
  'EMEA|giantx': { bucket: 'giantx', tag: 'GX' },
  'EMEA|koi': { bucket: 'mkoi', tag: 'MKOI' },
  'EMEA|mkoi': { bucket: 'mkoi', tag: 'MKOI' },
  'PACIFIC|detonation gaming': { bucket: 'dfm', tag: 'DFM' },
  'PACIFIC|detonation focusme': { bucket: 'dfm', tag: 'DFM' },
  'PACIFIC|gen g': { bucket: 'geng', tag: 'GEN' },
  'PACIFIC|global esports': { bucket: 'ge', tag: 'GE' },
};

const FALLBACK_TAGS = {
  'full sense': 'FS',
  'varrel': 'VL',
  'envy': 'NV',
  'eternal fire': 'EF',
  'pcific': 'PCF',
  'kru visa': 'KRÜ',
  'kru esports': 'KRÜ',
  'bbl esports': 'BBL',
  'gen g': 'GEN',
  'global esports': 'GE',
  'mkoi': 'MKOI',
  'giantx': 'GX',
  'detonation focusme': 'DFM',
};

function canonicalTeamBucket(team) {
  const league = String(team.league ?? '').toUpperCase();
  const normalized = normName(team.name);
  const mapped = ORG_REBRANDS[`${league}|${normalized}`];
  if (mapped) return `${league}|${mapped.bucket}`;
  return `${league}|${normalized || team.id}`;
}

function preferredTag(team, group) {
  const normalized = normName(team.name);
  const league = String(team.league ?? '').toUpperCase();
  const mapped = ORG_REBRANDS[`${league}|${normalized}`];
  if (mapped?.tag) return mapped.tag;
  const tagged = group.find(t => t.tag && t.tag.trim())?.tag?.trim();
  if (tagged) return tagged;
  if (FALLBACK_TAGS[normalized]) return FALLBACK_TAGS[normalized];
  const words = String(team.name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.map(w => w[0]).join('').slice(0, 4).toUpperCase();
  return String(team.name ?? '?').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase() || '?';
}

export function resolveNodeKey(network, key) {
  if (!key || !network) return key;
  return network.teamAliases?.get(key) ?? key;
}

export function createNetwork({ players, teams, stints }) {
  const nodes = new Map();
  for (const player of players) {
    nodes.set(`player-${player.id}`, { ...player, type: 'player', label: player.handle });
  }

  // Track latest observation per raw teamId so canonicalization picks the newest org identity.
  const rawLastSeen = new Map();
  const rawHasLatest = new Map();
  for (const stint of stints) {
    rawLastSeen.set(stint.teamId, Math.max(rawLastSeen.get(stint.teamId) ?? 0, stint.lastSeenAt ?? 0));
    if (stint.latest) rawHasLatest.set(stint.teamId, true);
  }

  // Group duplicate / rebranded org rows within the same league into one canonical team node.
  const buckets = new Map();
  for (const team of teams) {
    const bucketKey = canonicalTeamBucket(team);
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey).push(team);
  }

  const teamIdToCanonical = new Map();
  const teamAliases = new Map();
  for (const group of buckets.values()) {
    const sorted = [...group].sort((a, b) =>
      Number(Boolean(rawHasLatest.get(b.id))) - Number(Boolean(rawHasLatest.get(a.id)))
      || (rawLastSeen.get(b.id) ?? 0) - (rawLastSeen.get(a.id) ?? 0)
      || Number(Boolean(b.tag)) - Number(Boolean(a.tag))
      || b.id - a.id);
    const primary = sorted[0];
    const canonicalKey = `team-${primary.id}`;
    const tag = preferredTag(primary, sorted);
    const aliases = [...new Set(
      group.flatMap(t => [t.tag, t.name])
        .filter(Boolean)
        .filter(val => val.toLowerCase() !== primary.name.toLowerCase() && val.toUpperCase() !== tag.toUpperCase()),
    )];
    const mergedIds = group.map(t => t.id);

    nodes.set(canonicalKey, {
      ...primary,
      tag,
      type: 'team',
      label: primary.name,
      aliases,
      mergedIds,
    });

    for (const member of group) {
      teamIdToCanonical.set(member.id, canonicalKey);
      if (`team-${member.id}` !== canonicalKey) {
        teamAliases.set(`team-${member.id}`, canonicalKey);
      }
    }
  }

  const edges = new Map();
  const years = new Set();
  const leagues = new Map();
  for (const stint of stints) {
    const player = `player-${stint.personId}`;
    const team = teamIdToCanonical.get(stint.teamId) ?? `team-${stint.teamId}`;
    if (!nodes.has(player) || !nodes.has(team)) continue;
    const key = `${player}:${team}`;
    if (!edges.has(key)) edges.set(key, { key, player, team, stints: [] });
    edges.get(key).stints.push(stint);
    const first = new Date(stint.firstSeenAt * 1000).getUTCFullYear();
    const last = new Date(stint.lastSeenAt * 1000).getUTCFullYear();
    for (let year = first; year <= last; year++) years.add(year);
  }

  // Merge overlapping/adjacent stints that came from merging rebrand rows (e.g. GE -> GES) on the same canonical org.
  for (const edge of edges.values()) {
    if (edge.stints.length <= 1) continue;
    const ordered = [...edge.stints].sort((a, b) => a.firstSeenAt - b.firstSeenAt || a.lastSeenAt - b.lastSeenAt);
    const merged = [ordered[0]];
    for (let i = 1; i < ordered.length; i++) {
      const prev = merged[merged.length - 1];
      const curr = ordered[i];
      // Only collapse if they come from different raw teamIds (rebrand continuity) and overlap or are within 45 days.
      if (prev.teamId !== curr.teamId && curr.firstSeenAt <= prev.lastSeenAt + 45 * 86400) {
        merged[merged.length - 1] = {
          ...prev,
          lastSeenAt: Math.max(prev.lastSeenAt, curr.lastSeenAt),
          latest: Boolean(prev.latest || curr.latest),
        };
      } else {
        merged.push(curr);
      }
    }
    edge.stints = merged;
  }

  const seenLeagues = [...new Set(teams.map(t => t.league))];
  seenLeagues.sort((a, b) => {
    const ia = LEAGUE_ORDER.indexOf(a);
    const ib = LEAGUE_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
  for (const league of seenLeagues) leagues.set(league, REGION_COLORS[league] ?? '#c7a5ed');

  // Month timeline: every month from the first listing to the last, with how many links were active.
  const activity = new Map();
  let lo = Infinity;
  let hi = -Infinity;
  for (const stint of stints) {
    lo = Math.min(lo, monthIndex(stint.firstSeenAt));
    hi = Math.max(hi, monthIndex(stint.lastSeenAt));
  }
  const months = [];
  for (let m = lo; m <= hi; m++) months.push(monthKey(m));
  for (const edge of edges.values()) {
    const active = new Set();
    for (const stint of edge.stints) {
      for (let m = monthIndex(stint.firstSeenAt); m <= monthIndex(stint.lastSeenAt); m++) active.add(m);
    }
    for (const m of active) activity.set(monthKey(m), (activity.get(monthKey(m)) ?? 0) + 1);
  }
  return {
    nodes,
    edges: [...edges.values()],
    teamAliases,
    years: [...years].sort((a, b) => b - a),
    leagues,
    months,
    activity: months.map(month => activity.get(month) ?? 0),
  };
}

const monthIndex = seconds => {
  const date = new Date(seconds * 1000);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
};
const monthKey = index => `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`;
export const isMonth = period => /^\d{4}-\d{2}$/.test(period ?? '');
export const monthLabel = month => new Date(`${month}-01T00:00:00Z`)
  .toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function periodRange(period) {
  if (isMonth(period)) {
    const [y, m] = period.split('-').map(Number);
    return [Date.UTC(y, m - 1, 1) / 1000, Date.UTC(y, m, 1) / 1000];
  }
  const year = Number(period);
  return [Date.UTC(year, 0, 1) / 1000, Date.UTC(year + 1, 0, 1) / 1000];
}

export function filterNetwork(network, { league, period }) {
  const edges = [];
  const adjacency = new Map();
  const [start, end] = periodRange(period);

  for (const edge of network.edges) {
    if (league && network.nodes.get(edge.team).league !== league) continue;
    const stints = edge.stints.filter(stint => {
      if (period === 'latest') return stint.latest;
      return !period || (stint.lastSeenAt >= start && stint.firstSeenAt < end);
    });
    if (!stints.length) continue;

    const visible = { ...edge, stints, latest: stints.some(stint => stint.latest) };
    edges.push(visible);
    for (const key of [edge.player, edge.team]) {
      if (!adjacency.has(key)) adjacency.set(key, []);
      adjacency.get(key).push(visible);
    }
  }
  return { edges, adjacency };
}

export function neighborhood(adjacency, focus, depth) {
  const nodes = new Set([focus]);
  const edges = new Set();
  let frontier = [focus];
  for (let hop = 0; hop < depth; hop++) {
    const next = [];
    for (const key of frontier) {
      for (const edge of adjacency.get(key) ?? []) {
        edges.add(edge.key);
        const neighbor = otherEnd(edge, key);
        if (nodes.has(neighbor)) continue;
        nodes.add(neighbor);
        next.push(neighbor);
      }
    }
    frontier = next;
  }
  return { nodes, edges };
}

const firstSeen = edge => Math.min(...edge.stints.map(stint => stint.firstSeenAt));
const lastSeen = edge => Math.max(...edge.stints.map(stint => stint.lastSeenAt));

// A player's teams in the order they were first listed.
export function careers(network) {
  const byPlayer = new Map();
  for (const edge of network.edges) {
    if (!byPlayer.has(edge.player)) byPlayer.set(edge.player, []);
    byPlayer.get(edge.player).push(edge);
  }
  for (const list of byPlayer.values()) list.sort((a, b) => firstSeen(a) - firstSeen(b));
  return byPlayer;
}

// Chronological stints for a player across canonical orgs (handles rejoins cleanly: T1 -> GEN -> T1).
export function playerTimeline(network, playerKey) {
  const entries = [];
  for (const edge of network.edges) {
    if (edge.player !== playerKey) continue;
    for (const stint of edge.stints) {
      entries.push({ team: edge.team, edgeKey: edge.key, stint });
    }
  }
  entries.sort((a, b) => a.stint.firstSeenAt - b.stint.firstSeenAt || a.stint.lastSeenAt - b.stint.lastSeenAt);
  // Collapse consecutive entries on the exact same canonical team into one tenure span.
  const collapsed = [];
  for (const item of entries) {
    const prev = collapsed[collapsed.length - 1];
    if (prev && prev.team === item.team) {
      prev.stint = {
        ...prev.stint,
        lastSeenAt: Math.max(prev.stint.lastSeenAt, item.stint.lastSeenAt),
        latest: Boolean(prev.stint.latest || item.stint.latest),
      };
    } else {
      collapsed.push({ ...item });
    }
  }
  return collapsed;
}

// The team a player was listed on just before joining `edge`'s team, if any.
export function previousTeam(career, edge) {
  const start = firstSeen(edge);
  let best = null;
  for (const other of career ?? []) {
    if (other === edge || other.team === edge.team || firstSeen(other) > start) continue;
    if (!best || lastSeen(other) > lastSeen(best)) best = other;
  }
  return best?.team ?? null;
}

// Fewest-hops route between two nodes, through players and teams. Returns node keys or null.
export function shortestPath(adjacency, from, to) {
  if (from === to) return [from];
  const parent = new Map([[from, null]]);
  let frontier = [from];
  while (frontier.length) {
    const next = [];
    for (const key of frontier) {
      for (const edge of adjacency.get(key) ?? []) {
        const other = otherEnd(edge, key);
        if (parent.has(other)) continue;
        parent.set(other, key);
        if (other === to) {
          const path = [to];
          while (parent.get(path[0])) path.unshift(parent.get(path[0]));
          return path;
        }
        next.push(other);
      }
    }
    frontier = next;
  }
  return null;
}

export const pathEdges = path => new Set(path.slice(1).map((key, i) => {
  const [a, b] = [path[i], key];
  return a.startsWith('player') ? `${a}:${b}` : `${b}:${a}`;
}));

// Order teams within a league so heavily connected rivals sit close together, minimizing chord crossings.
function orderLeagueTeams(teamKeys, weights, nodes) {
  if (teamKeys.length <= 2) {
    return [...teamKeys].sort((a, b) => (nodes.get(a)?.tag || '').localeCompare(nodes.get(b)?.tag || ''));
  }
  const degree = new Map();
  for (const key of teamKeys) {
    let total = 0;
    for (const [pairKey, w] of weights) {
      const [a, b] = pairKey.split('|');
      if (a === key || b === key) total += w;
    }
    degree.set(key, total);
  }
  const remaining = new Set(teamKeys);
  // Start with the highest-degree hub in the league
  const first = [...teamKeys].sort((a, b) => (degree.get(b) - degree.get(a))
    || (nodes.get(a)?.tag || '').localeCompare(nodes.get(b)?.tag || ''))[0];
  const ordered = [first];
  remaining.delete(first);

  while (remaining.size) {
    const leftEnd = ordered[0];
    const rightEnd = ordered[ordered.length - 1];
    let bestKey = null;
    let bestSide = 'right';
    let bestScore = -1;
    for (const cand of remaining) {
      const wLeft = weights.get([leftEnd, cand].sort().join('|')) ?? 0;
      const wRight = weights.get([rightEnd, cand].sort().join('|')) ?? 0;
      const score = Math.max(wLeft, wRight);
      const side = wLeft > wRight ? 'left' : 'right';
      if (score > bestScore
        || (score === bestScore && (degree.get(cand) ?? 0) > (degree.get(bestKey) ?? -1))
        || (score === bestScore && (degree.get(cand) ?? 0) === (degree.get(bestKey) ?? -1)
          && (nodes.get(cand)?.tag || '').localeCompare(nodes.get(bestKey)?.tag || '') < 0)) {
        bestKey = cand;
        bestSide = side;
        bestScore = score;
      }
    }
    if (bestSide === 'left') ordered.unshift(bestKey);
    else ordered.push(bestKey);
    remaining.delete(bestKey);
  }
  return ordered;
}

// Directed team-to-team transfer projection for the Transfer Ring and Flow Matrix.
// Collapses single-team leaf players into team roster counts and exposes clean from -> to pipelines.
export function buildTransferRing(network, visible, { league = '', period = '', crossRegionOnly = false } = {}) {
  const [periodStart, periodEnd] = period && period !== 'latest' ? periodRange(period) : [null, null];

  // Collect visible canonical teams
  const visibleTeamKeys = new Set();
  for (const key of visible.adjacency.keys()) {
    if (network.nodes.get(key)?.type === 'team') visibleTeamKeys.add(key);
  }
  // If a league is selected, ensure all teams of that league with any visible presence stay included
  if (league) {
    for (const key of visibleTeamKeys) {
      if (network.nodes.get(key)?.league !== league) visibleTeamKeys.delete(key);
    }
  }

  // Group all stints per player across the whole network so we always know the true previous team
  // even when period === 'latest' or a single month is selected.
  const stintsByPlayer = new Map();
  for (const edge of network.edges) {
    if (!stintsByPlayer.has(edge.player)) stintsByPlayer.set(edge.player, []);
    for (const stint of edge.stints) {
      stintsByPlayer.get(edge.player).push({ team: edge.team, edgeKey: edge.key, stint });
    }
  }

  const transfers = [];
  for (const [playerKey, raw] of stintsByPlayer) {
    raw.sort((a, b) => a.stint.firstSeenAt - b.stint.firstSeenAt || a.stint.lastSeenAt - b.stint.lastSeenAt);
    // Collapse consecutive stints on the same canonical org
    const timeline = [];
    for (const item of raw) {
      const prev = timeline[timeline.length - 1];
      if (prev && prev.team === item.team) {
        prev.stint = {
          ...prev.stint,
          lastSeenAt: Math.max(prev.stint.lastSeenAt, item.stint.lastSeenAt),
          latest: Boolean(prev.stint.latest || item.stint.latest),
        };
      } else {
        timeline.push({ ...item });
      }
    }
    if (timeline.length < 2) continue;

    const playerNode = network.nodes.get(playerKey);
    for (let i = 1; i < timeline.length; i++) {
      const prev = timeline[i - 1];
      const curr = timeline[i];
      if (prev.team === curr.team) continue;

      // Filter by period:
      // - '' (All): keep all chronological moves
      // - 'latest': keep moves into a player's current active team (shows where today's rosters came from)
      // - month/year: keep moves where the destination stint is active during that period
      if (period === 'latest') {
        if (!curr.stint.latest) continue;
      } else if (periodStart != null) {
        if (!(curr.stint.lastSeenAt >= periodStart && curr.stint.firstSeenAt < periodEnd)) continue;
      }

      const fromNode = network.nodes.get(prev.team);
      const toNode = network.nodes.get(curr.team);
      if (!fromNode || !toNode) continue;

      const crossRegion = fromNode.league !== toNode.league;
      if (crossRegionOnly && !crossRegion) continue;

      // If filtering to a single league, keep transfers where both endpoints belong to that league.
      if (league && (fromNode.league !== league || toNode.league !== league)) continue;
      // Ensure both teams exist on the ring (when period === 'latest', add origin team if it is in the league filter)
      if (!visibleTeamKeys.has(prev.team)) {
        if (!league || fromNode.league === league) visibleTeamKeys.add(prev.team);
        else continue;
      }
      if (!visibleTeamKeys.has(curr.team)) {
        if (!league || toNode.league === league) visibleTeamKeys.add(curr.team);
        else continue;
      }

      const justMoved = Boolean(
        isMonth(period)
        && curr.stint.firstSeenAt >= periodStart
        && curr.stint.firstSeenAt < periodEnd,
      );

      transfers.push({
        id: `${playerKey}:${prev.team}->${curr.team}:${curr.stint.firstSeenAt}`,
        player: playerKey,
        playerLabel: playerNode?.label ?? playerKey,
        from: prev.team,
        to: curr.team,
        movedAt: curr.stint.firstSeenAt,
        fromStint: prev.stint,
        toStint: curr.stint,
        active: Boolean(curr.stint.latest),
        crossRegion,
        justMoved,
      });
    }
  }

  // Aggregate directed pipelines from -> to
  const pipelineMap = new Map();
  const pairWeights = new Map();
  for (const move of transfers) {
    const key = `${move.from}->${move.to}`;
    if (!pipelineMap.has(key)) {
      pipelineMap.set(key, {
        key,
        from: move.from,
        to: move.to,
        transfers: [],
        count: 0,
        activeCount: 0,
        justMovedCount: 0,
        crossRegion: move.crossRegion,
      });
    }
    const pipe = pipelineMap.get(key);
    pipe.transfers.push(move);
    pipe.count++;
    if (move.active) pipe.activeCount++;
    if (move.justMoved) pipe.justMovedCount++;

    const undirKey = [move.from, move.to].sort().join('|');
    pairWeights.set(undirKey, (pairWeights.get(undirKey) ?? 0) + 1);
  }

  for (const pipe of pipelineMap.values()) {
    pipe.transfers.sort((a, b) => Number(b.active) - Number(a.active) || b.movedAt - a.movedAt || a.playerLabel.localeCompare(b.playerLabel));
  }

  // Per-team roster & transfer stats
  const teamStats = new Map();
  for (const key of visibleTeamKeys) {
    const edgesForTeam = visible.adjacency.get(key) ?? [];
    const rosterCount = edgesForTeam.filter(e => e.latest).length || edgesForTeam.length;
    teamStats.set(key, {
      rosterCount,
      totalPlayers: edgesForTeam.length,
      incoming: [],
      outgoing: [],
      degree: 0,
    });
  }
  for (const move of transfers) {
    const fromStat = teamStats.get(move.from);
    const toStat = teamStats.get(move.to);
    if (fromStat) {
      fromStat.outgoing.push(move);
      fromStat.degree++;
    }
    if (toStat) {
      toStat.incoming.push(move);
      toStat.degree++;
    }
  }
  for (const stat of teamStats.values()) {
    stat.incoming.sort((a, b) => Number(b.active) - Number(a.active) || b.movedAt - a.movedAt);
    stat.outgoing.sort((a, b) => Number(b.active) - Number(a.active) || b.movedAt - a.movedAt);
  }

  // When crossRegionOnly is enabled, only keep teams that participate in cross-region moves so the ring stays focused.
  if (crossRegionOnly) {
    for (const key of [...visibleTeamKeys]) {
      if ((teamStats.get(key)?.degree ?? 0) === 0) visibleTeamKeys.delete(key);
    }
  }

  // Group teams by league in canonical league order, ordered internally to minimize crossings
  const byLeague = new Map();
  for (const key of visibleTeamKeys) {
    const teamLeague = network.nodes.get(key)?.league ?? 'OTHER';
    if (!byLeague.has(teamLeague)) byLeague.set(teamLeague, []);
    byLeague.get(teamLeague).push(key);
  }

  const orderedTeams = [];
  const leagueGroups = [];
  const leagueKeys = [...byLeague.keys()].sort((a, b) => {
    const ia = LEAGUE_ORDER.indexOf(a);
    const ib = LEAGUE_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });

  for (const lg of leagueKeys) {
    const sorted = orderLeagueTeams(byLeague.get(lg), pairWeights, network.nodes);
    const startIndex = orderedTeams.length;
    for (const key of sorted) orderedTeams.push(network.nodes.get(key));
    leagueGroups.push({
      key: lg,
      label: regionLabel(lg),
      color: network.leagues.get(lg) ?? REGION_COLORS[lg] ?? '#90baff',
      startIndex,
      endIndex: orderedTeams.length - 1,
      count: sorted.length,
    });
  }

  const pipelines = [...pipelineMap.values()].sort((a, b) => a.count - b.count);
  return {
    teams: orderedTeams,
    transfers,
    pipelines,
    teamStats,
    leagues: leagueGroups,
  };
}

// Headline findings for the story strip. Each one is a spotlight: nodes + edges + transfer keys to light up.
export function findStories(network) {
  const stories = [];
  const byPlayer = careers(network);
  const name = key => network.nodes.get(key)?.label ?? key;
  const tag = key => network.nodes.get(key)?.tag || name(key);
  const spot = edges => ({
    nodes: new Set(edges.flatMap(edge => [edge.player, edge.team])),
    edges: new Set(edges.map(edge => edge.key)),
  });

  let travelled = null;
  for (const [player, list] of byPlayer) {
    if (!travelled || list.length > travelled[1].length) travelled = [player, list];
  }
  if (travelled && travelled[1].length > 2) {
    stories.push({
      id: 'travelled',
      kicker: 'Most travelled',
      title: name(travelled[0]),
      detail: `${travelled[1].length} teams`,
      focusPlayer: travelled[0],
      ...spot(travelled[1]),
    });
  }

  const pairs = new Map();
  for (const list of byPlayer.values()) {
    const teams = [...new Set(list.map(edge => edge.team))].sort();
    for (let i = 0; i < teams.length; i++) {
      for (let j = i + 1; j < teams.length; j++) {
        const key = `${teams[i]}|${teams[j]}`;
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
    }
  }
  const [pair, shared] = [...pairs]
    .filter(([key]) => {
      const [a, b] = key.split('|');
      return a !== b && name(a).toLowerCase() !== name(b).toLowerCase();
    })
    .sort((a, b) => b[1] - a[1])[0] ?? [];
  if (shared > 1) {
    const [a, b] = pair.split('|');
    const edges = [...byPlayer.values()]
      .filter(list => list.some(e => e.team === a) && list.some(e => e.team === b))
      .flat()
      .filter(edge => edge.team === a || edge.team === b);
    stories.push({
      id: 'pair',
      kicker: 'Closest rivals',
      title: `${tag(a)} & ${tag(b)}`,
      detail: `${shared} shared players`,
      teams: [a, b],
      ...spot(edges),
    });
  }

  let move = null;
  for (const list of byPlayer.values()) {
    for (const edge of list) {
      const from = previousTeam(list, edge);
      if (!from || network.nodes.get(from).league === network.nodes.get(edge.team).league) continue;
      if (!move || firstSeen(edge) > firstSeen(move.edge)) move = { edge, from, list };
    }
  }
  if (move) {
    const edges = move.list.filter(e => e === move.edge || e.team === move.from);
    stories.push({
      id: 'cross',
      kicker: 'Latest cross-region move',
      title: name(move.edge.player),
      detail: `${tag(move.from)} to ${tag(move.edge.team)}`,
      teams: [move.from, move.edge.team],
      ...spot(edges),
    });
  }

  const newest = network.months.at(-1);
  const fresh = [];
  for (const list of byPlayer.values()) {
    for (const edge of list) {
      if (monthKey(monthIndex(firstSeen(edge))) !== newest || !previousTeam(list, edge)) continue;
      fresh.push(edge, list.find(e => e.team === previousTeam(list, edge)));
    }
  }
  if (fresh.length) {
    stories.push({
      id: 'fresh',
      kicker: 'New this month',
      title: `${fresh.length / 2} ${fresh.length === 2 ? 'move' : 'moves'}`,
      detail: monthLabel(newest),
      period: newest,
      ...spot(fresh),
    });
  }
  return stories;
}
