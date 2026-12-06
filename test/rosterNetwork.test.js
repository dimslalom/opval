import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTransferRing,
  createNetwork,
  filterNetwork,
  findStories,
  pathEdges,
  playerTimeline,
  resolveNodeKey,
  shortestPath,
} from '../apps/call/src/lib/rosterNetwork.js';

const day = (y, m) => Date.UTC(y, m - 1, 15) / 1000;
const stint = (id, personId, teamId, from, to, latest = false) =>
  ({ id, personId, teamId, firstSeenAt: day(...from), lastSeenAt: day(...to), latest, sourceId: 1 });

const network = createNetwork({
  players: [{ id: 1, handle: 'Ace' }, { id: 2, handle: 'Bolt' }, { id: 3, handle: 'Cove' }],
  teams: [
    { id: 1, name: 'Alpha', tag: 'ALP', league: 'EMEA' },
    { id: 2, name: 'Bravo', tag: 'BRV', league: 'AMERICAS' },
    { id: 3, name: 'Charlie', tag: 'CHR', league: 'EMEA' },
  ],
  stints: [
    stint(1, 1, 1, [2024, 1], [2024, 6]),
    stint(2, 1, 2, [2024, 8], [2024, 9], true),
    stint(3, 2, 2, [2024, 1], [2024, 9], true),
    stint(4, 3, 3, [2024, 2], [2024, 3], true),
  ],
});

test('months span the whole timeline and count active links', () => {
  assert.equal(network.months[0], '2024-01');
  assert.equal(network.months.at(-1), '2024-09');
  assert.equal(network.activity[0], 2); // Ace at Alpha, Bolt at Bravo
  assert.equal(filterNetwork(network, { period: '2024-07' }).edges.length, 1);
});

test('shortest path runs through shared teams', () => {
  const { adjacency } = filterNetwork(network, {});
  const path = shortestPath(adjacency, 'player-2', 'team-1');
  assert.deepEqual(path, ['player-2', 'team-2', 'player-1', 'team-1']);
  assert.deepEqual([...pathEdges(path)], ['player-2:team-2', 'player-1:team-2', 'player-1:team-1']);
  assert.equal(shortestPath(adjacency, 'player-2', 'player-3'), null);
});

test('stories find the cross-region move', () => {
  const cross = findStories(network).find(story => story.id === 'cross');
  assert.equal(cross.title, 'Ace');
  assert.equal(cross.detail, 'ALP to BRV');
});

test('canonical org merging collapses rebrands and eliminates fake self-transfers', () => {
  const rebrandNet = createNetwork({
    players: [
      { id: 10, handle: 'Meteor' },
      { id: 11, handle: 'Munchkin' },
      { id: 12, handle: 'Solo' },
    ],
    teams: [
      { id: 23, name: 'GEN.G', tag: 'GENG', league: 'PACIFIC' },
      { id: 32, name: 'GEN.G', tag: 'GEN', league: 'PACIFIC' },
      { id: 27, name: 'T1', tag: 'T1', league: 'PACIFIC' },
      { id: 21, name: 'DETONATION GAMING', tag: 'DNG', league: 'PACIFIC' },
      { id: 31, name: 'DETONATION FOCUSME', tag: 'DFM', league: 'PACIFIC' },
    ],
    stints: [
      stint(1, 10, 23, [2023, 1], [2023, 10]),
      stint(2, 10, 32, [2023, 11], [2024, 9]),
      stint(3, 10, 27, [2024, 10], [2025, 8], true),
      stint(4, 11, 27, [2023, 1], [2023, 9]),
      stint(5, 11, 32, [2023, 10], [2024, 10], true),
      stint(6, 12, 21, [2023, 1], [2023, 8]),
      stint(7, 12, 31, [2023, 9], [2024, 5], true),
    ],
  });

  // GENG (23) resolves into GEN (32), DNG (21) resolves into DFM (31)
  assert.equal(resolveNodeKey(rebrandNet, 'team-23'), 'team-32');
  assert.equal(resolveNodeKey(rebrandNet, 'team-21'), 'team-31');
  assert.equal([...rebrandNet.nodes.values()].filter(n => n.type === 'team').length, 3);

  // Solo's DNG -> DFM stint collapses to a single canonical tenure (not a transfer!)
  assert.equal(playerTimeline(rebrandNet, 'player-12').length, 1);

  const visible = filterNetwork(rebrandNet, {});
  const ring = buildTransferRing(rebrandNet, visible);

  // Only real inter-org transfers remain: Meteor (GEN -> T1) and Munchkin (T1 -> GEN)
  assert.equal(ring.transfers.length, 2);
  assert.equal(ring.pipelines.length, 2);
  assert.ok(ring.pipelines.some(p => p.from === 'team-32' && p.to === 'team-27' && p.count === 1));
  assert.ok(ring.pipelines.some(p => p.from === 'team-27' && p.to === 'team-32' && p.count === 1));
  // DFM has 0 transfers, 1 roster player collapsed cleanly
  assert.equal(ring.teamStats.get('team-31').degree, 0);
  assert.equal(ring.teamStats.get('team-31').rosterCount, 1);
});

test('buildTransferRing handles latest period and cross-region filtering', () => {
  const visible = filterNetwork(network, { period: 'latest' });
  const latestRing = buildTransferRing(network, visible, { period: 'latest' });

  // Ace's latest stint at Bravo retains incoming transfer Alpha -> Bravo
  assert.equal(latestRing.transfers.length, 1);
  assert.equal(latestRing.transfers[0].from, 'team-1');
  assert.equal(latestRing.transfers[0].to, 'team-2');
  assert.equal(latestRing.transfers[0].crossRegion, true);

  const crossOnly = buildTransferRing(network, filterNetwork(network, {}), { crossRegionOnly: true });
  assert.equal(crossOnly.teams.length, 2);
  assert.equal(crossOnly.pipelines.length, 1);
});
