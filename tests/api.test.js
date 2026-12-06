'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../src/app');
const ledger = require('../src/ledger');

let app, base;
const jar = {};

async function call(who, method, url, body, raw = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (jar[who]) headers.Cookie = jar[who];
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (sc.length) jar[who] = sc[0].split(';')[0];
  const data = raw ? await res.text() : await res.json();
  return { status: res.status, data };
}
const reg = (who, n) => call(who, 'POST', '/api/auth/register', {
  studentId: `S${1000 + n}`, name: `Voter ${n}`, email: `v${n}@uni.edu`, department: 'CS', password: 'password123'
});

test.before(async () => {
  app = createApp({ adminPassword: 'adminpass1', adminId: 'ADMIN' });
  base = `http://127.0.0.1:${await app.listen(0)}`;
});
test.after(() => app.close());

test('registration, login and session', async () => {
  assert.strictEqual((await reg('a', 1)).status, 200);
  assert.strictEqual((await call('a', 'GET', '/api/me')).data.user.studentId, 'S1001');
  assert.strictEqual((await reg('dup', 1)).status, 409);
  assert.strictEqual((await call('x', 'POST', '/api/auth/login', { studentId: 'S1001', password: 'nope' })).status, 401);
  assert.strictEqual((await call('a2', 'POST', '/api/auth/login', { studentId: 's1001', password: 'password123' })).status, 200);
});

test('validation rejects weak input', async () => {
  const r = await call('z', 'POST', '/api/auth/register', { studentId: 'S2000', name: 'A', email: 'bad', password: 'short' });
  assert.strictEqual(r.status, 400);
});

test('mutations require JSON content type (CSRF defence)', async () => {
  const res = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.strictEqual(res.status, 415);
});

test('voting flow: one ballot per position, tallies, receipt verification', async () => {
  const { data: list } = await call('a', 'GET', '/api/elections');
  const election = (await call('a', 'GET', `/api/elections/${list.elections[0].id}`)).data.election;
  const pos = election.positions[0];
  const cand = pos.candidates[0];

  const v = await call('a', 'POST', `/api/elections/${election.id}/vote`, { positionId: pos.id, candidateId: cand.id });
  assert.strictEqual(v.status, 200);
  assert.match(v.data.receipt.receiptId, /^VG-/);

  const dup = await call('a', 'POST', `/api/elections/${election.id}/vote`, { positionId: pos.id, candidateId: pos.candidates[1].id });
  assert.strictEqual(dup.status, 409);

  const other = await call('a', 'POST', `/api/elections/${election.id}/vote`, { positionId: election.positions[1].id, abstain: true });
  assert.strictEqual(other.status, 200);

  const results = (await call('a', 'GET', `/api/elections/${election.id}/results`)).data;
  const row = results.positions[0].candidates.find((c) => c.id === cand.id);
  assert.strictEqual(row.votes, 1);
  assert.strictEqual(results.positions[1].abstain, 1);
  assert.strictEqual(results.turnout.voters, 1);

  const ver = (await call('anon', 'GET', `/api/verify/${v.data.receipt.receiptId}`)).data;
  assert.strictEqual(ver.found, true);
  assert.strictEqual(ver.choice, cand.name);
  assert.strictEqual(ver.ledgerIntact, true);
  assert.strictEqual((await call('anon', 'GET', '/api/verify/VG-0000-0000-0000-0000')).data.found, false);
});

test('rejects candidate from another position and missing choice', async () => {
  const election = (await call('a', 'GET', `/api/elections/${(await call('a', 'GET', '/api/elections')).data.elections[0].id}`)).data.election;
  await reg('b', 2);
  const wrong = await call('b', 'POST', `/api/elections/${election.id}/vote`, { positionId: election.positions[0].id, candidateId: election.positions[1].candidates[0].id });
  assert.strictEqual(wrong.status, 400);
  const none = await call('b', 'POST', `/api/elections/${election.id}/vote`, { positionId: election.positions[0].id });
  assert.strictEqual(none.status, 400);
});

test('ballots are anonymous: no voter identity stored with choices', () => {
  for (const b of app.store.data.ballots) {
    assert.deepStrictEqual(Object.keys(b).sort(), ['candidateId', 'electionId', 'hash', 'index', 'positionId', 'prevHash', 'receiptId', 'timestamp']);
  }
  for (const p of app.store.data.participation) assert.strictEqual('candidateId' in p, false);
});

test('ledger detects tampering', () => {
  assert.strictEqual(ledger.verifyChain(app.store).valid, true);
  const original = app.store.data.ballots[0].candidateId;
  app.store.data.ballots[0].candidateId = 'cand-forged';
  const broken = ledger.verifyChain(app.store);
  assert.strictEqual(broken.valid, false);
  assert.strictEqual(broken.brokenAt, 0);
  app.store.data.ballots[0].candidateId = original;
  assert.strictEqual(ledger.verifyChain(app.store).valid, true);
});

test('admin endpoints are protected', async () => {
  assert.strictEqual((await call('a', 'GET', '/api/admin/stats')).status, 403);
  assert.strictEqual((await call('nobody', 'GET', '/api/admin/stats')).status, 401);
  assert.strictEqual((await call('admin', 'POST', '/api/auth/login', { studentId: 'ADMIN', password: 'adminpass1' })).status, 200);
  assert.strictEqual((await call('admin', 'GET', '/api/admin/stats')).status, 200);
});

test('admins cannot vote', async () => {
  const el = (await call('admin', 'GET', '/api/elections')).data.elections[0];
  const full = (await call('admin', 'GET', `/api/elections/${el.id}`)).data.election;
  const r = await call('admin', 'POST', `/api/elections/${el.id}/vote`, { positionId: full.positions[0].id, abstain: true });
  assert.strictEqual(r.status, 403);
});

test('admin election lifecycle and structural locks', async () => {
  const created = (await call('admin', 'POST', '/api/admin/elections', { title: 'Club Election', description: 'Test' })).data.election;
  assert.strictEqual(created.status, 'draft');
  assert.strictEqual((await call('admin', 'POST', `/api/admin/elections/${created.id}/status`, { status: 'open' })).status, 409); // no positions yet
  const pos = (await call('admin', 'POST', `/api/admin/elections/${created.id}/positions`, { title: 'Chair' })).data.position;
  const cand = (await call('admin', 'POST', `/api/admin/positions/${pos.id}/candidates`, { name: 'Jo Smith', party: 'Indie', partyColor: '#112233', avatarUrl: '' })).data.candidate;
  assert.strictEqual((await call('admin', 'PUT', `/api/admin/candidates/${cand.id}`, { bio: 'Updated bio' })).data.candidate.bio, 'Updated bio');
  assert.strictEqual((await call('admin', 'POST', `/api/admin/candidates/${cand.id}`, {})).status, 404);
  // drafts are hidden from voters
  assert.strictEqual((await call('a', 'GET', `/api/elections/${created.id}`)).status, 404);
  assert.strictEqual((await call('admin', 'POST', `/api/admin/elections/${created.id}/status`, { status: 'open' })).status, 200);
  // locked once open
  assert.strictEqual((await call('admin', 'DELETE', `/api/admin/candidates/${cand.id}`)).status, 409);
  assert.strictEqual((await call('admin', 'POST', `/api/admin/elections/${created.id}/positions`, { title: 'Late' })).status, 409);
  assert.strictEqual((await call('admin', 'DELETE', `/api/admin/elections/${created.id}`)).status, 409);
  // close; voting then blocked and results public
  assert.strictEqual((await call('admin', 'POST', `/api/admin/elections/${created.id}/status`, { status: 'closed' })).status, 200);
  assert.strictEqual((await call('a', 'POST', `/api/elections/${created.id}/vote`, { positionId: pos.id, candidateId: cand.id })).status, 409);
  assert.strictEqual((await call('a', 'GET', `/api/elections/${created.id}/results`)).status, 200);
  assert.strictEqual((await call('admin', 'POST', `/api/admin/elections/${created.id}/status`, { status: 'open' })).status, 409); // no reopening
});

test('results hidden from voters while voting is open and live results are off', async () => {
  const e = (await call('admin', 'POST', '/api/admin/elections', { title: 'Hidden tally', showLiveResults: false })).data.election;
  const p = (await call('admin', 'POST', `/api/admin/elections/${e.id}/positions`, { title: 'Chair' })).data.position;
  await call('admin', 'POST', `/api/admin/positions/${p.id}/candidates`, { name: 'Pat Doe' });
  await call('admin', 'POST', `/api/admin/elections/${e.id}/status`, { status: 'open' });
  assert.strictEqual((await call('a', 'GET', `/api/elections/${e.id}/results`)).status, 403);
  assert.strictEqual((await call('admin', 'GET', `/api/elections/${e.id}/results`)).status, 200);
});

test('voter roll import with invite codes', async () => {
  await call('admin', 'PUT', '/api/admin/settings', { openRegistration: false });
  assert.strictEqual((await call('n', 'POST', '/api/auth/register', { studentId: 'S7777', name: 'Newbie', email: 'n@uni.edu', password: 'password123' })).status, 403);
  const imp = (await call('admin', 'POST', '/api/admin/voters/import', { csv: 'studentId,name,email,department\nS5000,Rolled Voter,roll@uni.edu,Law\nbad,x,y' })).data;
  assert.strictEqual(imp.imported, 1);
  assert.strictEqual(imp.skipped, 1);
  const body = { studentId: 'S5000', name: 'Rolled Voter', email: 'roll@uni.edu', password: 'password123' };
  assert.strictEqual((await call('r', 'POST', '/api/auth/register', body)).status, 403);
  assert.strictEqual((await call('r', 'POST', '/api/auth/register', { ...body, inviteCode: imp.invites[0].inviteCode })).status, 200);
  assert.strictEqual((await call('r', 'POST', '/api/auth/register', { ...body, inviteCode: imp.invites[0].inviteCode })).status, 409);
});

test('disabled accounts lose access; CSV export and audit log work', async () => {
  const voters = (await call('admin', 'GET', '/api/admin/voters')).data.voters;
  const target = voters.find((v) => v.studentId === 'S1002');
  assert.strictEqual((await call('admin', 'PATCH', `/api/admin/voters/${target.id}`, { disabled: true })).status, 200);
  assert.strictEqual((await call('b', 'GET', '/api/me')).data.user, null);
  const el = (await call('admin', 'GET', '/api/elections')).data.elections[0];
  const csv = await call('admin', 'GET', `/api/admin/elections/${el.id}/export.csv`, undefined, true);
  assert.strictEqual(csv.status, 200);
  assert.match(csv.data, /Position,Candidate,Party,Votes/);
  const audit = (await call('admin', 'GET', '/api/admin/audit')).data;
  assert.ok(audit.audit.some((a) => a.action === 'vote.cast'));
  assert.ok(audit.audit.filter((a) => a.action === 'vote.cast').every((a) => !/cand-/.test(a.detail)));
});

test('login is rate limited', async () => {
  for (let i = 0; i < 5; i++) await call('rl', 'POST', '/api/auth/login', { studentId: 'S1001', password: 'wrong' + i });
  assert.strictEqual((await call('rl', 'POST', '/api/auth/login', { studentId: 'S1001', password: 'password123' })).status, 429);
});

test('static files served and path traversal blocked', async () => {
  const res = await fetch(base + '/%2e%2e/package.json');
  assert.notStrictEqual(res.status, 200);
  const res2 = await fetch(base + '/../server.js');
  assert.notStrictEqual(res2.status, 200);
});
