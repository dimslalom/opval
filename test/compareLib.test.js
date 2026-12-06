import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatTenure,
  playerConnections,
  rosterSummary,
  teamConnections,
} from '../apps/call/src/lib/compare.js';

test('teamConnections finds shared alumni and cross-roster former teammates', () => {
  const linksA = [
    // Person 1 currently on Team 1, formerly on Team 2 (alumni) and Team 3
    { personId: 1, handle: 'alpha', teamId: 1, team: 'Org A', kind: 'player', first: 100, last: 500, open: true },
    { personId: 1, handle: 'alpha', teamId: 2, team: 'Org B', kind: 'player', first: 10, last: 90, open: false },
    // Person 2 currently on Team 1, overlapped with Person 3 on Team 3
    { personId: 2, handle: 'bravo', teamId: 1, team: 'Org A', kind: 'player', first: 200, last: 500, open: true },
    { personId: 2, handle: 'bravo', teamId: 3, team: 'Org C', kind: 'player', first: 50, last: 150, open: false },
  ];
  const linksB = [
    { personId: 3, handle: 'charlie', teamId: 2, team: 'Org B', kind: 'player', first: 200, last: 500, open: true },
    { personId: 3, handle: 'charlie', teamId: 3, team: 'Org C', kind: 'player', first: 100, last: 180, open: false },
  ];

  const res = teamConnections(1, 2, linksA, linksB, new Set([1, 2]), new Set([3]));
  assert.equal(res.alumni.length, 1);
  assert.equal(res.alumni[0].handle, 'alpha');
  assert.equal(res.alumni[0].onA, true);
  assert.equal(res.teammates.length, 1);
  assert.equal(res.teammates[0].a.handle, 'bravo');
  assert.equal(res.teammates[0].b.handle, 'charlie');
  assert.equal(res.teammates[0].team, 'Org C');
});

test('playerConnections detects overlapping teammate stints vs non-overlapping shared orgs', () => {
  const mA = [
    { teamId: 1, team: 'PRX', joined: { by: 100 }, left: { after: 300 }, lastSeenAt: 300 },
    { teamId: 2, team: 'RRQ', joined: { by: 400 }, left: null, lastSeenAt: 600 },
  ];
  const mB = [
    { teamId: 1, team: 'PRX', joined: { by: 200 }, left: { after: 400 }, lastSeenAt: 400 },
    { teamId: 2, team: 'RRQ', joined: { by: 100 }, left: { after: 200 }, lastSeenAt: 200 },
  ];
  const res = playerConnections(mA, mB);
  assert.deepEqual(res.teammateOn.map(x => x.team), ['PRX']);
  assert.deepEqual(res.sharedOrgs.map(x => x.team), ['PRX', 'RRQ']);
});

test('rosterSummary and formatTenure compute averages and next contract expiry', () => {
  const now = 1000 * 86400;
  const sum = rosterSummary([
    { kind: 'player', presence: 'present', joined: { by: 900 * 86400 }, contractEnd: '2026' },
    { kind: 'player', presence: 'present', joined: { by: 700 * 86400 }, contractEnd: '2027' },
    { kind: 'coach', presence: 'present', joined: { by: 800 * 86400 }, contractEnd: '2026' },
  ], now);
  assert.equal(sum.players.length, 2);
  assert.equal(sum.staff.length, 1);
  assert.equal(sum.avgDays, 200);
  assert.equal(sum.nextExpiry, 2026);
  assert.equal(sum.expiringCount, 1);
  assert.equal(formatTenure(20), '20d');
  assert.equal(formatTenure(200), '7mo');
  assert.equal(formatTenure(730), '2y');
});
