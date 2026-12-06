import { isAuthorized } from './auth.js';
import { ingestMatches, recordSource } from './store.js';
import { MAX_BODY_BYTES, validateEnvelope } from './validate.js';
import { ingestTransfers, ingestContracts } from './roster.js';
import { ingestRosterRun, RosterReadError } from '../roster/ingest.js';

const GCD_LEAGUES = ['AMERICAS', 'CN', 'EMEA', 'PACIFIC'];
const GCD_ARCHIVE_SHEET = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vRmmWiBmMMD43m5VtZq54nKlmj0ZtythsA1qCpegwx-iRptx2HEsG0T3cQlG1r2AIiKxBWnaurJZQ9Q/pubhtml';

async function postArchive(db, body, now) {
  const timestamp = body.captureTimestamp;
  if (typeof timestamp !== 'string' || !/^\d{14}$/.test(timestamp) || body.runId !== `wayback-${timestamp}`)
    return reply({ error: 'invalid Wayback capture timestamp or run ID' }, 400);
  const iso = timestamp.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, '$1-$2-$3T$4:$5:$6.000Z');
  const date = new Date(iso);
  const observedAt = date.getTime() / 1000;
  if (!Number.isFinite(observedAt) || date.toISOString() !== iso || timestamp < '20221101000000' || observedAt > now)
    return reply({ error: 'invalid Wayback capture date' }, 400);

  const expectLeagues = timestamp < '20240101000000' ? GCD_LEAGUES.filter(league => league !== 'CN') : GCD_LEAGUES;
  try {
    const result = await ingestRosterRun(db, {
      sourceId: 'riot-gcd', runKey: body.runId, observedAt, rows: body.contracts, expectLeagues,
      archiveUrl: `https://web.archive.org/web/${timestamp}/${GCD_ARCHIVE_SHEET}`,
    });
    return reply(result);
  } catch (error) {
    if (error instanceof RosterReadError) return reply({ error: error.message }, error.status);
    throw error;
  }
}

// Feed routes: POST /internal/ingest (bearer) and read-only GET /api/feed/*.
// Raw stats only. Points are computed by the client's shared scoring module,
// so a rule change never needs a re-ingest.

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function reply(body, status = 200, cache = 'no-store') {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cache, ...SECURITY },
  });
}

const PUBLIC_CACHE = 'public, max-age=30, s-maxage=60, stale-while-revalidate=300';

async function readBody(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    const error = new Error('payload too large');
    error.status = 413;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error('invalid json');
    error.status = 400;
    throw error;
  }
}

async function postIngest(request, env) {
  if (!(await isAuthorized(request, env))) return reply({ error: 'unauthorized' }, 401);
  let body;
  try {
    body = await readBody(request);
  } catch (error) {
    return reply({ error: error.message }, error.status ?? 400);
  }
  const envelope = validateEnvelope(body);
  if (!envelope.ok) return reply({ error: envelope.error }, envelope.status);

  const now = Math.floor(Date.now() / 1000);
  if (body.kind === 'contracts-archive') return postArchive(env.DB, body, now);
  if (body.kind === 'matches') {
    const result = await ingestMatches(env.DB, body, now);
    await recordSource(env.DB, 'matches', { ok: true }, now);
    return reply(result);
  }
  if (body.kind === 'transfers' || body.kind === 'contracts') {
    // The evidence model (worker/roster) takes every GCD row: players, coaches, reserves. Its
    // failure is recorded on roster_sources and never blocks the legacy game path below.
    let evidence;
    if (body.kind === 'contracts') {
      try {
        // An older poller sends active players only, with no role on any row: such a read says
        // nothing about coaches and staff, so it must not close them.
        const covers = body.contracts.some(r => r && r.role != null) ? null : ['player'];
        evidence = await ingestRosterRun(env.DB, { sourceId: 'riot-gcd', runKey: body.runId, observedAt: now, rows: body.contracts, expectLeagues: GCD_LEAGUES, covers });
      } catch (error) { evidence = { error: error.message }; }
    }
    try {
      const result = body.kind === 'transfers' ? await ingestTransfers(env.DB, body, now) : await ingestContracts(env.DB, body, now);
      await recordSource(env.DB, body.kind, { ok: true }, now);
      return reply(evidence ? { ...result, evidence } : result);
    } catch (error) {
      await recordSource(env.DB, body.kind, { ok: false, error: error.message }, now);
      return reply(evidence ? { error: error.message, evidence } : { error: error.message }, 400);
    }
  }
  if (body.kind === 'heartbeat') {
    await recordSource(env.DB, 'heartbeat', { ok: true }, now);
    return reply({ ok: true });
  }
  // schedule/players/transfers/values/contracts land in later slices.
  return reply({ error: `kind ${body.kind} is not implemented yet` }, 501);
}

async function getMeta(env) {
  const { results } = await env.DB.prepare('SELECT * FROM feed_sources').all();
  const staleMinutes = Number(env.FEED_STALE_MINUTES ?? 120);
  const now = Math.floor(Date.now() / 1000);
  const sources = {};
  for (const row of results) {
    sources[row.source] = {
      lastAttemptAt: row.last_attempt_at,
      lastSuccessAt: row.last_success_at,
      lastError: row.last_error,
    };
  }
  const last = Math.max(0, ...results.map(r => r.last_success_at ?? 0));
  return reply({
    schemaVersion: 1,
    generatedAt: now,
    attribution: env.FEED_ATTRIBUTION ?? 'Data: vlr.gg',
    sources,
    stale: last > 0 ? now - last > staleMinutes * 60 : true,
  }, 200, PUBLIC_CACHE);
}

const matchRow = r => ({
  matchId: r.match_id, eventId: r.event_id, stage: r.stage, series: r.series, bestOf: r.best_of,
  startsAt: r.starts_at, status: r.status, statsRank: r.stats_rank, roundId: r.round_id,
  teams: [
    { id: r.team1_id, name: r.team1_name, tag: r.team1_tag, score: r.score1 },
    { id: r.team2_id, name: r.team2_name, tag: r.team2_tag, score: r.score2 },
  ],
  winner: r.winner, forfeit: !!r.forfeit, firstFinalAt: r.first_final_at,
});

async function getSchedule(env, url) {
  const event = Number(url.searchParams.get('event'));
  if (!Number.isInteger(event) || event <= 0) return reply({ error: 'event required' }, 400);
  const { results } = await env.DB
    .prepare('SELECT * FROM feed_matches WHERE event_id = ?1 ORDER BY starts_at, match_id')
    .bind(event).all();
  return reply({ event, matches: results.map(matchRow) }, 200, PUBLIC_CACHE);
}

export async function loadMatch(env, id) {
  const match = await env.DB.prepare('SELECT * FROM feed_matches WHERE match_id = ?1').bind(id).first();
  if (!match) return null;
  const maps = (await env.DB
    .prepare('SELECT * FROM feed_maps WHERE match_id = ?1 ORDER BY map_no').bind(id).all()).results;
  const rows = (await env.DB
    .prepare(`SELECT pm.*, p.handle FROM feed_player_maps pm
              LEFT JOIN feed_players p ON p.vlr_id = pm.vlr_id WHERE pm.match_id = ?1`).bind(id).all()).results;
  return {
    ...matchRow(match),
    maps: maps.map(m => ({
      gameId: m.game_id, mapNo: m.map_no, map: m.map_name, pickedBy: m.picked_by, score: [m.score1, m.score2],
      halves: { t1: { atk: m.t1_atk, def: m.t1_def }, t2: { atk: m.t2_atk, def: m.t2_def } },
      players: rows.filter(p => p.game_id === m.game_id).map(p => ({
        vlrId: p.vlr_id, handle: p.handle, side: p.side, teamTag: p.team_tag, agent: p.agent, r2: p.r2, acs: p.acs,
        k: p.k, d: p.d, a: p.a, kast: p.kast, adr: p.adr, hs: p.hs, fk: p.fk, fd: p.fd,
        mk: [p.mk2, p.mk3, p.mk4, p.mk5], cl: [p.cl1, p.cl2, p.cl3, p.cl4, p.cl5],
      })),
    })),
  };
}

// Every player the feed has seen: id, handle and current team tag. No real names, ever.
async function getPlayers(env) {
  const { results } = await env.DB
    .prepare('SELECT vlr_id, handle, country, team_tag, status, last_played_at FROM feed_players ORDER BY team_tag, handle').all();
  return reply({
    players: results.map(p => ({
      vlrId: p.vlr_id, handle: p.handle, country: p.country, teamTag: p.team_tag, status: p.status, lastPlayedAt: p.last_played_at,
    })),
  }, 200, PUBLIC_CACHE);
}

async function getMatch(env, id) {
  const match = await loadMatch(env, id);
  return match ? reply(match, 200, PUBLIC_CACHE) : reply({ error: 'not found' }, 404);
}

async function getRound(env, roundId) {
  const { results } = await env.DB
    .prepare('SELECT match_id FROM feed_matches WHERE round_id = ?1 ORDER BY starts_at').bind(roundId).all();
  const matches = [];
  for (const r of results) matches.push(await loadMatch(env, r.match_id));
  return reply({ roundId, matches }, 200, PUBLIC_CACHE);
}

const looseTeam = s => String(s ?? '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\b(esports?|gaming|team|club|valorant|visa)\b/g, '')
  .replace(/[^a-z0-9]/g, '');

const TEAM_TAG_ALIASES = {
  geng: ['gen', 'geng'], gen: ['gen', 'geng'],
  kru: ['kru', 'krü'], 'krü': ['kru', 'krü'],
  gx: ['gx', 'giantx'], giantx: ['gx', 'giantx'],
  nv: ['nv', 'envy'], envy: ['nv', 'envy'],
  vl: ['vl', 'varrel'], varrel: ['vl', 'varrel'],
};

function teamMatcher(name, tag) {
  const nameKey = looseTeam(name);
  const tagLower = String(tag ?? '').trim().toLowerCase();
  const tagSet = new Set(tagLower ? (TEAM_TAG_ALIASES[tagLower] ?? [tagLower]) : []);
  if (nameKey && TEAM_TAG_ALIASES[nameKey]) {
    for (const a of TEAM_TAG_ALIASES[nameKey]) tagSet.add(a);
  }
  return (mName, mTag) => {
    const k = looseTeam(mName);
    if (nameKey && k && (k === nameKey || (nameKey.length >= 4 && (k.includes(nameKey) || nameKey.includes(k))))) return true;
    const t = String(mTag ?? '').trim().toLowerCase();
    if (t && tagSet.has(t)) return true;
    return false;
  };
}

const roundNum = (v, digits = 2) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);
const matchWinner = m => (m.winner === 1 || m.winner === 2
  ? m.winner
  : m.score1 != null && m.score2 != null && m.score1 !== m.score2
    ? (m.score1 > m.score2 ? 1 : 2)
    : null);

function summarizePlayers(rows) {
  const byHandle = new Map();
  for (const r of rows) {
    const key = String(r.handle ?? '').trim().toLowerCase();
    if (!key) continue;
    let p = byHandle.get(key);
    if (!p) {
      p = {
        handle: r.handle, maps: 0, r2Sum: 0, r2N: 0, acsSum: 0, acsN: 0,
        k: 0, d: 0, a: 0, kastSum: 0, kastN: 0, adrSum: 0, adrN: 0, hsSum: 0, hsN: 0,
        fk: 0, fd: 0, clutches: 0, multiKills: 0, agents: new Map(),
      };
      byHandle.set(key, p);
    }
    p.maps += 1;
    if (r.r2 != null) { p.r2Sum += r.r2; p.r2N += 1; }
    if (r.acs != null) { p.acsSum += r.acs; p.acsN += 1; }
    p.k += r.k ?? 0;
    p.d += r.d ?? 0;
    p.a += r.a ?? 0;
    if (r.kast != null) { p.kastSum += r.kast; p.kastN += 1; }
    if (r.adr != null) { p.adrSum += r.adr; p.adrN += 1; }
    if (r.hs != null) { p.hsSum += r.hs; p.hsN += 1; }
    p.fk += r.fk ?? 0;
    p.fd += r.fd ?? 0;
    p.clutches += (r.cl1 ?? 0) + (r.cl2 ?? 0) + (r.cl3 ?? 0) + (r.cl4 ?? 0) + (r.cl5 ?? 0);
    p.multiKills += (r.mk2 ?? 0) + (r.mk3 ?? 0) + (r.mk4 ?? 0) + (r.mk5 ?? 0);
    if (r.agent) p.agents.set(r.agent, (p.agents.get(r.agent) ?? 0) + 1);
  }
  const out = {};
  for (const [key, p] of byHandle) {
    const topAgents = [...p.agents.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([agent, maps]) => ({ agent, maps }));
    out[key] = {
      handle: p.handle,
      maps: p.maps,
      r2: p.r2N ? roundNum(p.r2Sum / p.r2N, 2) : null,
      acs: p.acsN ? Math.round(p.acsSum / p.acsN) : null,
      kd: p.d > 0 ? roundNum(p.k / p.d, 2) : roundNum(p.k, 2),
      kast: p.kastN ? Math.round(p.kastSum / p.kastN) : null,
      adr: p.adrN ? Math.round(p.adrSum / p.adrN) : null,
      hs: p.hsN ? Math.round(p.hsSum / p.hsN) : null,
      fkPerMap: p.maps ? roundNum(p.fk / p.maps, 2) : 0,
      fdPerMap: p.maps ? roundNum(p.fd / p.maps, 2) : 0,
      clutches: p.clutches,
      multiKills: p.multiKills,
      topAgents,
    };
  }
  return out;
}

async function getCompareTeams(env, url) {
  const aName = (url.searchParams.get('a') ?? '').trim();
  const bName = (url.searchParams.get('b') ?? '').trim();
  const aTag = (url.searchParams.get('atag') ?? '').trim();
  const bTag = (url.searchParams.get('btag') ?? '').trim();
  if ((!aName && !aTag) || (!bName && !bTag)) return reply({ error: 'a and b required' }, 400);

  const matchA = teamMatcher(aName, aTag);
  const matchB = teamMatcher(bName, bTag);

  const { results: allFinal } = await env.DB
    .prepare(`SELECT match_id, event_id, stage, series, best_of, starts_at, team1_name, team2_name,
      team1_tag, team2_tag, score1, score2, winner, forfeit
      FROM feed_matches WHERE status = 'final' ORDER BY starts_at DESC, match_id DESC LIMIT 600`)
    .all();

  const aMatches = [];
  const bMatches = [];
  const h2hMatches = [];
  const relevantIds = new Set();

  for (const m of allFinal) {
    const t1A = matchA(m.team1_name, m.team1_tag);
    const t2A = matchA(m.team2_name, m.team2_tag);
    const t1B = matchB(m.team1_name, m.team1_tag);
    const t2B = matchB(m.team2_name, m.team2_tag);
    const sideA = t1A ? 1 : t2A ? 2 : 0;
    const sideB = t1B ? 1 : t2B ? 2 : 0;
    if (sideA) { aMatches.push({ m, side: sideA }); relevantIds.add(m.match_id); }
    if (sideB) { bMatches.push({ m, side: sideB }); relevantIds.add(m.match_id); }
    if (sideA && sideB && sideA !== sideB) h2hMatches.push({ m, sideA, sideB });
  }

  let mapRows = [];
  let playerRows = [];
  if (relevantIds.size > 0) {
    const idsJson = JSON.stringify([...relevantIds]);
    const [mapsRes, playersRes] = await Promise.all([
      env.DB.prepare(`SELECT game_id, match_id, map_no, map_name, picked_by, score1, score2, t1_atk, t1_def, t2_atk, t2_def
        FROM feed_maps WHERE match_id IN (SELECT value FROM json_each(?1)) ORDER BY match_id, map_no`).bind(idsJson).all(),
      env.DB.prepare(`SELECT pm.match_id, pm.side, pm.agent, pm.r2, pm.acs, pm.k, pm.d, pm.a, pm.kast, pm.adr, pm.hs,
        pm.fk, pm.fd, pm.mk2, pm.mk3, pm.mk4, pm.mk5, pm.cl1, pm.cl2, pm.cl3, pm.cl4, pm.cl5, p.handle
        FROM feed_player_maps pm LEFT JOIN feed_players p ON p.vlr_id = pm.vlr_id
        WHERE pm.match_id IN (SELECT value FROM json_each(?1))`).bind(idsJson).all(),
    ]);
    mapRows = mapsRes.results;
    playerRows = playersRes.results;
  }

  const mapsByMatch = new Map();
  for (const r of mapRows) {
    const list = mapsByMatch.get(r.match_id) ?? [];
    list.push(r);
    mapsByMatch.set(r.match_id, list);
  }
  const playersByMatchSide = new Map();
  for (const r of playerRows) {
    const key = `${r.match_id}:${r.side}`;
    const list = playersByMatchSide.get(key) ?? [];
    list.push(r);
    playersByMatchSide.set(key, list);
  }

  const buildSide = entries => {
    let wins = 0; let losses = 0; let mapWins = 0; let mapLosses = 0;
    const recent = [];
    const byMap = new Map();
    const pRows = [];
    for (const { m, side } of entries) {
      const w = matchWinner(m);
      const won = w === side;
      if (w === 1 || w === 2) {
        if (won) wins += 1; else losses += 1;
        if (recent.length < 5) recent.push(won ? 'W' : 'L');
      }
      const sFor = side === 1 ? m.score1 : m.score2;
      const sAgainst = side === 1 ? m.score2 : m.score1;
      if (Number.isFinite(sFor) && Number.isFinite(sAgainst)) {
        mapWins += sFor;
        mapLosses += sAgainst;
      }
      for (const mp of mapsByMatch.get(m.match_id) ?? []) {
        const msFor = side === 1 ? mp.score1 : mp.score2;
        const msAgainst = side === 1 ? mp.score2 : mp.score1;
        const rec = byMap.get(mp.map_name) ?? { map: mp.map_name, played: 0, wins: 0, losses: 0, roundsFor: 0, roundsAgainst: 0, atk: 0, def: 0 };
        rec.played += 1;
        if (msFor > msAgainst) rec.wins += 1; else if (msAgainst > msFor) rec.losses += 1;
        rec.roundsFor += msFor ?? 0;
        rec.roundsAgainst += msAgainst ?? 0;
        rec.atk += (side === 1 ? mp.t1_atk : mp.t2_atk) ?? 0;
        rec.def += (side === 1 ? mp.t1_def : mp.t2_def) ?? 0;
        byMap.set(mp.map_name, rec);
      }
      const sideRows = playersByMatchSide.get(`${m.match_id}:${side}`);
      if (sideRows) pRows.push(...sideRows);
    }
    const maps = [...byMap.values()].sort((x, y) => y.played - x.played || y.wins - x.wins || x.map.localeCompare(y.map));
    return {
      record: { wins, losses, mapWins, mapLosses, matches: entries.length },
      recent,
      maps,
      players: summarizePlayers(pRows),
    };
  };

  let aWins = 0; let bWins = 0;
  const series = h2hMatches.map(({ m, sideA, sideB }) => {
    const scoreA = sideA === 1 ? m.score1 : m.score2;
    const scoreB = sideB === 1 ? m.score1 : m.score2;
    const w = matchWinner(m);
    const winner = w === sideA ? 'a' : w === sideB ? 'b' : null;
    if (winner === 'a') aWins += 1;
    if (winner === 'b') bWins += 1;
    const maps = (mapsByMatch.get(m.match_id) ?? []).map(mp => ({
      map: mp.map_name,
      scoreA: sideA === 1 ? mp.score1 : mp.score2,
      scoreB: sideB === 1 ? mp.score1 : mp.score2,
    }));
    return {
      matchId: m.match_id, eventId: m.event_id, stage: m.stage, series: m.series,
      startsAt: m.starts_at, scoreA, scoreB, winner, maps,
    };
  });

  return reply({
    h2h: { aWins, bWins, matches: series },
    a: buildSide(aMatches),
    b: buildSide(bMatches),
  }, 200, PUBLIC_CACHE);
}

async function getComparePlayers(env, url) {
  const aHandle = (url.searchParams.get('a') ?? '').trim();
  const bHandle = (url.searchParams.get('b') ?? '').trim();
  if (!aHandle || !bHandle) return reply({ error: 'a and b required' }, 400);

  const aLower = aHandle.toLowerCase();
  const bLower = bHandle.toLowerCase();

  const { results: pMeta } = await env.DB
    .prepare('SELECT vlr_id, handle, country, team_tag FROM feed_players WHERE lower(handle) IN (?1, ?2)')
    .bind(aLower, bLower).all();

  const aIds = pMeta.filter(p => p.handle.toLowerCase() === aLower).map(p => p.vlr_id);
  const bIds = pMeta.filter(p => p.handle.toLowerCase() === bLower).map(p => p.vlr_id);
  const allIds = [...new Set([...aIds, ...bIds])];

  let rows = [];
  if (allIds.length > 0) {
    rows = (await env.DB.prepare(`SELECT pm.*, p.handle, m.winner, m.score1 AS m_score1, m.score2 AS m_score2,
      m.event_id, m.starts_at, mp.score1, mp.score2, mp.map_name
      FROM feed_player_maps pm
      JOIN feed_players p ON p.vlr_id = pm.vlr_id
      JOIN feed_matches m ON m.match_id = pm.match_id AND m.status = 'final'
      LEFT JOIN feed_maps mp ON mp.game_id = pm.game_id
      WHERE pm.vlr_id IN (SELECT value FROM json_each(?1))
      ORDER BY m.starts_at DESC, pm.game_id DESC LIMIT 600`)
      .bind(JSON.stringify(allIds)).all()).results;
  }

  const buildPlayer = (handle, lower, metaList) => {
    const mine = rows.filter(r => r.handle.toLowerCase() === lower);
    if (mine.length === 0) {
      const m = metaList[0];
      return { found: false, handle: m?.handle ?? handle, country: m?.country ?? null, teamTag: m?.team_tag ?? null, maps: 0, matches: 0, wins: 0, losses: 0, agents: [] };
    }
    const summary = summarizePlayers(mine)[lower];
    const matchOutcomes = new Map();
    const agentMap = new Map();
    for (const r of mine) {
      const w = matchWinner({ winner: r.winner, score1: r.m_score1, score2: r.m_score2 });
      if (!matchOutcomes.has(r.match_id) && (w === 1 || w === 2)) {
        matchOutcomes.set(r.match_id, w === r.side);
      }
      if (r.agent) {
        const a = agentMap.get(r.agent) ?? { agent: r.agent, maps: 0, wins: 0, r2Sum: 0, r2N: 0 };
        a.maps += 1;
        const mapWon = r.score1 != null && r.score2 != null ? (r.side === 1 ? r.score1 > r.score2 : r.score2 > r.score1) : false;
        if (mapWon) a.wins += 1;
        if (r.r2 != null) { a.r2Sum += r.r2; a.r2N += 1; }
        agentMap.set(r.agent, a);
      }
    }
    let wins = 0; let losses = 0;
    for (const w of matchOutcomes.values()) { if (w) wins += 1; else losses += 1; }
    const agents = [...agentMap.values()]
      .sort((x, y) => y.maps - x.maps || (y.r2N ? y.r2Sum / y.r2N : 0) - (x.r2N ? x.r2Sum / x.r2N : 0))
      .slice(0, 4)
      .map(a => ({ agent: a.agent, maps: a.maps, winRate: Math.round((a.wins / a.maps) * 100), r2: a.r2N ? roundNum(a.r2Sum / a.r2N, 2) : null }));
    const m = metaList[0];
    return {
      found: true,
      handle: m?.handle ?? summary.handle,
      country: m?.country ?? null,
      teamTag: m?.team_tag ?? mine[0]?.team_tag ?? null,
      matches: matchOutcomes.size,
      wins,
      losses,
      ...summary,
      agents,
    };
  };

  // Maps where both players appeared (together or against each other).
  const aByGame = new Map(rows.filter(r => r.handle.toLowerCase() === aLower).map(r => [r.game_id, r]));
  let togetherMaps = 0; let againstMaps = 0; let aWinsAgainst = 0; let bWinsAgainst = 0;
  for (const rb of rows.filter(r => r.handle.toLowerCase() === bLower)) {
    const ra = aByGame.get(rb.game_id);
    if (!ra) continue;
    if (ra.side === rb.side) {
      togetherMaps += 1;
    } else {
      againstMaps += 1;
      if (ra.score1 != null && ra.score2 != null) {
        const aWon = ra.side === 1 ? ra.score1 > ra.score2 : ra.score2 > ra.score1;
        if (aWon) aWinsAgainst += 1;
        else if (ra.score1 !== ra.score2) bWinsAgainst += 1;
      }
    }
  }

  return reply({
    a: buildPlayer(aHandle, aLower, pMeta.filter(p => p.handle.toLowerCase() === aLower)),
    b: buildPlayer(bHandle, bLower, pMeta.filter(p => p.handle.toLowerCase() === bLower)),
    h2h: { togetherMaps, againstMaps, aWinsAgainst, bWinsAgainst },
  }, 200, PUBLIC_CACHE);
}

export async function handleFeed(request, env, url) {
  const path = url.pathname;
  if (path === '/internal/ingest') {
    return request.method === 'POST' ? postIngest(request, env) : reply({ error: 'method not allowed' }, 405);
  }
  if (request.method !== 'GET') return reply({ error: 'method not allowed' }, 405);
  if (path === '/api/feed/meta') return getMeta(env);
  if (path === '/api/feed/schedule') return getSchedule(env, url);
  if (path === '/api/feed/players') return getPlayers(env);
  if (path === '/api/feed/compare/teams') return getCompareTeams(env, url);
  if (path === '/api/feed/compare/players') return getComparePlayers(env, url);
  let m;
  if ((m = path.match(/^\/api\/feed\/matches\/(\d+)$/))) return getMatch(env, Number(m[1]));
  if ((m = path.match(/^\/api\/feed\/rounds\/([^/]+)$/))) return getRound(env, decodeURIComponent(m[1]));
  return reply({ error: 'not found' }, 404);
}
