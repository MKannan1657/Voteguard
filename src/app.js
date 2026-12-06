'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Store, uid } = require('./db');
const sec = require('./security');
const ledger = require('./ledger');
const { seedDemo } = require('./seed');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const SESSION_TTL = 8 * 3600; // seconds
const STREAM = Symbol('stream');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp'
};

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);

/* ---------- validators ---------- */
const text = (v, name, min, max) => {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(`${name} must be text.`);
  const s = v.trim();
  if (s.length < min) throw bad(min <= 1 ? `${name} is required.` : `${name} must be at least ${min} characters.`);
  if (s.length > max) throw bad(`${name} must be at most ${max} characters.`);
  return s;
};
const hexColor = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#4f46e5');
const httpUrl = (v, name) => {
  if (!v) return '';
  try {
    const u = new URL(v);
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error();
    return u.toString();
  } catch { throw bad(`${name} must be a valid http(s) URL.`); }
};
const isoDate = (v, name) => {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  if (isNaN(d)) throw bad(`${name} is not a valid date.`);
  return d.toISOString();
};
const password = (v) => {
  if (typeof v !== 'string' || v.length < 8) throw bad('Password must be at least 8 characters.');
  if (v.length > 128) throw bad('Password is too long.');
  return v;
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseCookies(header) {
  const out = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const csvCell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const parseCsv = (src) => {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
};

function loadSecret(dataFile) {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (!dataFile || dataFile === ':memory:') return crypto.randomBytes(32).toString('hex');
  const file = path.join(path.dirname(dataFile), 'session.key');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}

/* ---------- application factory ---------- */
function createApp(opts = {}) {
  const store = new Store(opts.dataFile || ':memory:');
  const secret = opts.secret || loadSecret(opts.dataFile);
  const D = () => store.data;
  const limits = {
    login: new sec.RateLimiter(5, 15 * 60e3),
    register: new sec.RateLimiter(10, 60 * 60e3),
    verify: new sec.RateLimiter(30, 60e3),
    vote: new sec.RateLimiter(60, 60e3)
  };
  const sseClients = new Set();
  const routes = [];
  let bootstrap = null;

  /* ---- first-run bootstrap: admin account + demo election ---- */
  if (!D().users.some((u) => u.role === 'admin')) {
    const givenPw = opts.adminPassword || process.env.ADMIN_PASSWORD;
    const pw = givenPw || crypto.randomBytes(9).toString('base64url');
    const studentId = (opts.adminId || process.env.ADMIN_STUDENT_ID || 'ADMIN').toUpperCase();
    D().users.push({
      id: uid('usr'), studentId, name: 'Election Administrator', email: 'admin@localhost',
      department: 'Election Commission', role: 'admin', passHash: sec.hashPassword(pw),
      sv: 0, disabled: false, createdAt: new Date().toISOString()
    });
    bootstrap = { studentId, password: pw, generated: !givenPw };
    store.audit('system', 'admin.bootstrap', studentId);
  }
  if (!D().elections.length && opts.seedDemo !== false) seedDemo(store);
  store.save();

  /* ---- helpers ---- */
  const publicUser = (u) => ({ id: u.id, studentId: u.studentId, name: u.name, email: u.email, department: u.department, role: u.role });
  const effStatus = (e) => {
    if (e.status !== 'open') return e.status;
    const now = Date.now();
    if (e.endsAt && now > Date.parse(e.endsAt)) return 'closed';
    if (e.startsAt && now < Date.parse(e.startsAt)) return 'scheduled';
    return 'open';
  };
  const pubCand = (c) => ({ id: c.id, positionId: c.positionId, name: c.name, party: c.party, partyColor: c.partyColor, avatarUrl: c.avatarUrl, bio: c.bio, manifesto: c.manifesto });
  const getElection = (id) => {
    const e = D().elections.find((x) => x.id === id);
    if (!e) throw new HttpError(404, 'Election not found.');
    return e;
  };
  const electionView = (e, user) => ({
    id: e.id, title: e.title, description: e.description, status: effStatus(e), rawStatus: e.status,
    startsAt: e.startsAt, endsAt: e.endsAt, showLiveResults: e.showLiveResults,
    positions: D().positions.filter((p) => p.electionId === e.id).map((p) => ({
      id: p.id, title: p.title, description: p.description,
      candidates: D().candidates.filter((c) => c.positionId === p.id).map(pubCand)
    })),
    voted: user ? D().participation.filter((x) => x.electionId === e.id && x.userId === user.id).map((x) => x.positionId) : []
  });
  const eligibleCount = () => D().users.filter((u) => u.role === 'voter' && !u.disabled).length;
  const computeResults = (e) => {
    const ballots = D().ballots.filter((b) => b.electionId === e.id);
    const positions = D().positions.filter((p) => p.electionId === e.id).map((p) => {
      const candidates = D().candidates.filter((c) => c.positionId === p.id)
        .map((c) => ({ ...pubCand(c), votes: ballots.filter((b) => b.positionId === p.id && b.candidateId === c.id).length }));
      const abstain = ballots.filter((b) => b.positionId === p.id && b.candidateId === null).length;
      return { id: p.id, title: p.title, candidates, abstain, total: candidates.reduce((s, c) => s + c.votes, 0) + abstain };
    });
    const voters = new Set(D().participation.filter((x) => x.electionId === e.id).map((x) => x.userId)).size;
    const eligible = eligibleCount();
    return {
      election: { id: e.id, title: e.title, status: effStatus(e) },
      positions,
      turnout: { voters, eligible, percent: eligible ? Math.round((voters / eligible) * 1000) / 10 : 0 }
    };
  };
  const broadcast = (electionId) => {
    for (const c of sseClients) if (c.electionId === electionId) c.res.write(`event: update\ndata: ${Date.now()}\n\n`);
  };
  const heartbeat = setInterval(() => { for (const c of sseClients) c.res.write(': ping\n\n'); }, 25000);
  heartbeat.unref();

  const route = (method, pattern, access, handler) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, access, handler });
  };
  const ipOf = (req) => (process.env.TRUST_PROXY && req.headers['x-forwarded-for']
    ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress);
  const sessionCookie = (value, maxAge) =>
    `vg_session=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${opts.cookieSecure || process.env.COOKIE_SECURE ? '; Secure' : ''}`;
  const startSession = (ctx, user) => {
    ctx.cookies.push(sessionCookie(sec.signToken({ uid: user.id, sv: user.sv }, secret, SESSION_TTL), SESSION_TTL));
  };
  const userFromRequest = (req) => {
    const token = parseCookies(req.headers.cookie).vg_session;
    const p = token && sec.verifyToken(token, secret);
    if (!p) return null;
    const u = D().users.find((x) => x.id === p.uid);
    return u && !u.disabled && u.sv === p.sv ? u : null;
  };

  /* =========================================================
     AUTH
     ========================================================= */
  route('POST', '/api/auth/register', 'public', (ctx) => {
    const ip = ipOf(ctx.req);
    if (limits.register.blocked(ip)) throw new HttpError(429, 'Too many registration attempts. Try again later.');
    limits.register.hit(ip);
    const b = ctx.body;
    const studentId = text(b.studentId, 'Student ID', 3, 30).toUpperCase();
    if (!/^[A-Z0-9._-]+$/.test(studentId)) throw bad('Student ID may only contain letters, numbers, dots, dashes and underscores.');
    const name = text(b.name, 'Name', 2, 80);
    const email = text(b.email, 'Email', 5, 120).toLowerCase();
    if (!EMAIL_RE.test(email)) throw bad('Enter a valid email address.');
    const department = text(b.department, 'Department', 0, 80) || 'General Student';
    const pw = password(b.password);
    if (D().users.some((u) => u.email === email && u.studentId !== studentId)) throw new HttpError(409, 'That email is already in use.');

    let user = D().users.find((u) => u.studentId === studentId);
    if (user) {
      if (user.passHash) throw new HttpError(409, 'This Student ID is already registered. Please sign in.');
      const code = typeof b.inviteCode === 'string' ? b.inviteCode.trim().toUpperCase() : '';
      if (!code || sec.sha256(code) !== user.inviteHash) throw new HttpError(403, 'A valid invite code is required for this Student ID.');
      Object.assign(user, { name, email, department, passHash: sec.hashPassword(pw), inviteHash: null });
    } else {
      if (!D().settings.openRegistration) throw new HttpError(403, 'Registration is closed. Your Student ID is not on the voter roll.');
      user = { id: uid('usr'), studentId, name, email, department, role: 'voter', passHash: sec.hashPassword(pw), sv: 0, disabled: false, createdAt: new Date().toISOString() };
      D().users.push(user);
    }
    store.audit(user.id, 'auth.register', studentId);
    store.save();
    startSession(ctx, user);
    return { user: publicUser(user) };
  });

  route('POST', '/api/auth/login', 'public', (ctx) => {
    const studentId = text(ctx.body.studentId, 'Student ID', 1, 30).toUpperCase();
    const pw = typeof ctx.body.password === 'string' ? ctx.body.password : '';
    const key = `${ipOf(ctx.req)}|${studentId}`;
    if (limits.login.blocked(key)) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');
    const user = D().users.find((u) => u.studentId === studentId);
    const ok = sec.verifyPassword(pw, user ? user.passHash : '0'.repeat(32) + ':' + '0'.repeat(128));
    if (!user || !ok || user.disabled) {
      limits.login.hit(key);
      store.audit('anonymous', 'auth.login_failed', studentId);
      throw new HttpError(401, user && user.disabled ? 'This account has been disabled.' : 'Invalid Student ID or password.');
    }
    limits.login.clear(key);
    store.audit(user.id, 'auth.login', studentId);
    store.save();
    startSession(ctx, user);
    return { user: publicUser(user) };
  });

  route('POST', '/api/auth/logout', 'public', (ctx) => {
    ctx.cookies.push(sessionCookie('', 0));
    return { ok: true };
  });

  route('GET', '/api/me', 'public', (ctx) => ({ user: ctx.user ? publicUser(ctx.user) : null }));

  route('POST', '/api/auth/password', 'admin', (ctx) => {
    if (!sec.verifyPassword(String(ctx.body.current || ''), ctx.user.passHash)) throw new HttpError(403, 'Current password is incorrect.');
    ctx.user.passHash = sec.hashPassword(password(ctx.body.next));
    ctx.user.sv += 1;
    store.audit(ctx.user.id, 'auth.password_change');
    store.save();
    startSession(ctx, ctx.user);
    return { ok: true };
  });

  /* =========================================================
     ELECTIONS (voter facing)
     ========================================================= */
  route('GET', '/api/elections', 'public', (ctx) => {
    const isAdmin = ctx.user && ctx.user.role === 'admin';
    return {
      elections: D().elections.filter((e) => isAdmin || e.status !== 'draft').map((e) => {
        const v = electionView(e, ctx.user);
        return {
          id: v.id, title: v.title, description: v.description, status: v.status, startsAt: v.startsAt, endsAt: v.endsAt,
          showLiveResults: v.showLiveResults, positionCount: v.positions.length,
          candidateCount: v.positions.reduce((s, p) => s + p.candidates.length, 0),
          votedCount: v.voted.length
        };
      })
    };
  });

  route('GET', '/api/elections/:id', 'public', (ctx) => {
    const e = getElection(ctx.params.id);
    if (e.status === 'draft' && !(ctx.user && ctx.user.role === 'admin')) throw new HttpError(404, 'Election not found.');
    return { election: electionView(e, ctx.user) };
  });

  route('POST', '/api/elections/:id/vote', 'user', (ctx) => {
    if (ctx.user.role !== 'voter') throw new HttpError(403, 'Administrator accounts cannot cast ballots.');
    if (limits.vote.blocked(ctx.user.id)) throw new HttpError(429, 'Slow down a little.');
    limits.vote.hit(ctx.user.id);
    const e = getElection(ctx.params.id);
    const st = effStatus(e);
    if (st !== 'open') throw new HttpError(409, st === 'scheduled' ? 'Voting has not started yet.' : 'Voting is not open for this election.');
    const position = D().positions.find((p) => p.id === ctx.body.positionId && p.electionId === e.id);
    if (!position) throw bad('Unknown position.');
    let candidateId = ctx.body.candidateId ?? null;
    if (candidateId !== null) {
      if (!D().candidates.some((c) => c.id === candidateId && c.positionId === position.id)) throw bad('That candidate is not on the ballot for this position.');
    } else if (ctx.body.abstain !== true) throw bad('Choose a candidate or explicitly abstain.');
    if (D().participation.some((x) => x.userId === ctx.user.id && x.positionId === position.id)) {
      throw new HttpError(409, `You have already cast your ballot for "${position.title}".`);
    }
    // Two separate records: WHO voted (participation) and WHAT was chosen (ballot). They are not linked.
    D().participation.push({ electionId: e.id, positionId: position.id, userId: ctx.user.id, at: new Date().toISOString() });
    const ballot = ledger.appendBallot(store, { electionId: e.id, positionId: position.id, candidateId });
    store.audit(ctx.user.id, 'vote.cast', `${e.id}/${position.id}`); // no choice recorded
    store.save();
    broadcast(e.id);
    return {
      receipt: {
        receiptId: ballot.receiptId, electionId: e.id, electionTitle: e.title, positionId: position.id, positionTitle: position.title,
        timestamp: ballot.timestamp, ledgerIndex: ballot.index, hash: ballot.hash
      }
    };
  });

  route('GET', '/api/elections/:id/results', 'public', (ctx) => {
    const e = getElection(ctx.params.id);
    const isAdmin = ctx.user && ctx.user.role === 'admin';
    const st = effStatus(e);
    if (st === 'draft' && !isAdmin) throw new HttpError(404, 'Election not found.');
    if (!isAdmin && st !== 'closed' && !(e.showLiveResults && st !== 'scheduled')) {
      throw new HttpError(403, 'Results will be published when voting closes.');
    }
    return computeResults(e);
  });

  route('GET', '/api/elections/:id/stream', 'public', (ctx) => {
    const e = getElection(ctx.params.id);
    ctx.res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    ctx.res.write('retry: 3000\n\n');
    const client = { res: ctx.res, electionId: e.id };
    sseClients.add(client);
    ctx.req.on('close', () => sseClients.delete(client));
    return STREAM;
  });

  route('GET', '/api/verify/:receiptId', 'public', (ctx) => {
    const ip = ipOf(ctx.req);
    if (limits.verify.blocked(ip)) throw new HttpError(429, 'Too many lookups. Try again in a minute.');
    limits.verify.hit(ip);
    const id = ctx.params.receiptId.toUpperCase();
    const b = D().ballots.find((x) => x.receiptId === id);
    if (!b) return { found: false };
    const chain = ledger.verifyChain(store);
    const el = D().elections.find((e) => e.id === b.electionId);
    const pos = D().positions.find((p) => p.id === b.positionId);
    const cand = D().candidates.find((c) => c.id === b.candidateId);
    return {
      found: true, receiptId: b.receiptId, election: el && el.title, position: pos && pos.title,
      choice: cand ? cand.name : 'Abstained', timestamp: b.timestamp, ledgerIndex: b.index, hash: b.hash,
      ledgerIntact: chain.valid
    };
  });

  /* =========================================================
     ADMIN
     ========================================================= */
  const requireDraft = (e, what) => {
    if (e.status !== 'draft') throw new HttpError(409, `${what} can only be changed while the election is a draft, to protect ballot integrity.`);
  };

  route('GET', '/api/admin/stats', 'admin', () => ({
    voters: D().users.filter((u) => u.role === 'voter').length,
    activeVoters: D().users.filter((u) => u.role === 'voter' && u.passHash && !u.disabled).length,
    elections: D().elections.length,
    ballots: D().ballots.length,
    ledger: ledger.verifyChain(store),
    recent: D().audit.slice(-8).reverse(),
    perElection: D().elections.map((e) => ({ id: e.id, title: e.title, status: effStatus(e), turnout: computeResults(e).turnout }))
  }));

  route('POST', '/api/admin/elections', 'admin', (ctx) => {
    const b = ctx.body;
    const e = {
      id: uid('el'), title: text(b.title, 'Title', 3, 120), description: text(b.description, 'Description', 0, 1000),
      status: 'draft', startsAt: isoDate(b.startsAt, 'Start date'), endsAt: isoDate(b.endsAt, 'End date'),
      showLiveResults: b.showLiveResults === true, createdAt: new Date().toISOString()
    };
    if (e.startsAt && e.endsAt && e.endsAt <= e.startsAt) throw bad('End date must be after the start date.');
    D().elections.push(e);
    store.audit(ctx.user.id, 'election.create', e.id);
    store.save();
    return { election: electionView(e, null) };
  });

  route('PUT', '/api/admin/elections/:id', 'admin', (ctx) => {
    const e = getElection(ctx.params.id);
    const b = ctx.body;
    if (e.status === 'closed') throw new HttpError(409, 'Closed elections cannot be edited.');
    e.title = text(b.title ?? e.title, 'Title', 3, 120);
    e.description = text(b.description ?? e.description, 'Description', 0, 1000);
    if ('startsAt' in b) e.startsAt = isoDate(b.startsAt, 'Start date');
    if ('endsAt' in b) e.endsAt = isoDate(b.endsAt, 'End date');
    if (e.startsAt && e.endsAt && e.endsAt <= e.startsAt) throw bad('End date must be after the start date.');
    if ('showLiveResults' in b) e.showLiveResults = b.showLiveResults === true;
    store.audit(ctx.user.id, 'election.update', e.id);
    store.save();
    return { election: electionView(e, null) };
  });

  route('POST', '/api/admin/elections/:id/status', 'admin', (ctx) => {
    const e = getElection(ctx.params.id);
    const next = ctx.body.status;
    if (e.status === 'draft' && next === 'open') {
      const positions = D().positions.filter((p) => p.electionId === e.id);
      if (!positions.length) throw new HttpError(409, 'Add at least one position before opening the election.');
      const empty = positions.find((p) => !D().candidates.some((c) => c.positionId === p.id));
      if (empty) throw new HttpError(409, `Position "${empty.title}" has no candidates.`);
    } else if (!(e.status === 'open' && next === 'closed')) {
      throw new HttpError(409, `Cannot move an election from "${e.status}" to "${next}". Allowed: draft → open → closed.`);
    }
    e.status = next;
    store.audit(ctx.user.id, `election.${next}`, e.id);
    store.save();
    broadcast(e.id);
    return { election: electionView(e, null) };
  });

  route('DELETE', '/api/admin/elections/:id', 'admin', (ctx) => {
    const e = getElection(ctx.params.id);
    if (e.status !== 'draft') throw new HttpError(409, 'Only draft elections can be deleted. Opened or closed elections are kept for audit.');
    D().candidates = D().candidates.filter((c) => c.electionId !== e.id);
    D().positions = D().positions.filter((p) => p.electionId !== e.id);
    D().elections = D().elections.filter((x) => x.id !== e.id);
    store.audit(ctx.user.id, 'election.delete', e.id);
    store.save();
    return { ok: true };
  });

  route('GET', '/api/admin/elections/:id', 'admin', (ctx) => ({ election: electionView(getElection(ctx.params.id), null) }));

  route('POST', '/api/admin/elections/:id/positions', 'admin', (ctx) => {
    const e = getElection(ctx.params.id);
    requireDraft(e, 'Positions');
    const p = { id: uid('pos'), electionId: e.id, title: text(ctx.body.title, 'Position title', 2, 120), description: text(ctx.body.description, 'Description', 0, 400) };
    D().positions.push(p);
    store.audit(ctx.user.id, 'position.create', p.id);
    store.save();
    return { position: p };
  });

  route('PUT', '/api/admin/positions/:id', 'admin', (ctx) => {
    const p = D().positions.find((x) => x.id === ctx.params.id);
    if (!p) throw new HttpError(404, 'Position not found.');
    p.title = text(ctx.body.title ?? p.title, 'Position title', 2, 120);
    p.description = text(ctx.body.description ?? p.description, 'Description', 0, 400);
    store.audit(ctx.user.id, 'position.update', p.id);
    store.save();
    return { position: p };
  });

  route('DELETE', '/api/admin/positions/:id', 'admin', (ctx) => {
    const p = D().positions.find((x) => x.id === ctx.params.id);
    if (!p) throw new HttpError(404, 'Position not found.');
    requireDraft(getElection(p.electionId), 'Positions');
    D().candidates = D().candidates.filter((c) => c.positionId !== p.id);
    D().positions = D().positions.filter((x) => x.id !== p.id);
    store.audit(ctx.user.id, 'position.delete', p.id);
    store.save();
    return { ok: true };
  });

  const candidateFields = (b, base = {}) => ({
    name: text(b.name ?? base.name, 'Name', 2, 80),
    party: text(b.party ?? base.party, 'Party / group', 0, 80) || 'Independent',
    partyColor: hexColor(b.partyColor ?? base.partyColor),
    avatarUrl: httpUrl(b.avatarUrl ?? base.avatarUrl, 'Image URL'),
    bio: text(b.bio ?? base.bio, 'Biography', 0, 600),
    manifesto: text(b.manifesto ?? base.manifesto, 'Manifesto', 0, 3000)
  });

  route('POST', '/api/admin/positions/:id/candidates', 'admin', (ctx) => {
    const p = D().positions.find((x) => x.id === ctx.params.id);
    if (!p) throw new HttpError(404, 'Position not found.');
    requireDraft(getElection(p.electionId), 'Candidates');
    const c = { id: uid('cand'), electionId: p.electionId, positionId: p.id, ...candidateFields(ctx.body) };
    D().candidates.push(c);
    store.audit(ctx.user.id, 'candidate.create', c.id);
    store.save();
    return { candidate: pubCand(c) };
  });

  route('PUT', '/api/admin/candidates/:id', 'admin', (ctx) => {
    const c = D().candidates.find((x) => x.id === ctx.params.id);
    if (!c) throw new HttpError(404, 'Candidate not found.');
    if (getElection(c.electionId).status === 'closed') throw new HttpError(409, 'Closed elections cannot be edited.');
    Object.assign(c, candidateFields(ctx.body, c));
    store.audit(ctx.user.id, 'candidate.update', c.id);
    store.save();
    return { candidate: pubCand(c) };
  });

  route('DELETE', '/api/admin/candidates/:id', 'admin', (ctx) => {
    const c = D().candidates.find((x) => x.id === ctx.params.id);
    if (!c) throw new HttpError(404, 'Candidate not found.');
    requireDraft(getElection(c.electionId), 'Candidates');
    D().candidates = D().candidates.filter((x) => x.id !== c.id);
    store.audit(ctx.user.id, 'candidate.delete', c.id);
    store.save();
    return { ok: true };
  });

  route('GET', '/api/admin/voters', 'admin', () => ({
    openRegistration: D().settings.openRegistration,
    voters: D().users.map((u) => ({
      id: u.id, studentId: u.studentId, name: u.name, email: u.email, department: u.department, role: u.role,
      disabled: u.disabled, registered: Boolean(u.passHash), createdAt: u.createdAt,
      ballotsCast: D().participation.filter((x) => x.userId === u.id).length
    }))
  }));

  route('PATCH', '/api/admin/voters/:id', 'admin', (ctx) => {
    const u = D().users.find((x) => x.id === ctx.params.id);
    if (!u) throw new HttpError(404, 'User not found.');
    if (u.id === ctx.user.id) throw new HttpError(409, 'You cannot change your own account here.');
    if ('disabled' in ctx.body) { u.disabled = ctx.body.disabled === true; u.sv += 1; }
    if (ctx.body.role === 'admin' || ctx.body.role === 'voter') u.role = ctx.body.role;
    store.audit(ctx.user.id, 'voter.update', `${u.studentId} disabled=${u.disabled} role=${u.role}`);
    store.save();
    return { ok: true };
  });

 
    route('POST', '/api/admin/voters/:id/reset-password', 'admin', (ctx) => {
      const u = D().users.find((x) => x.id === ctx.params.id);

      if (!u || u.role !== 'voter' || !u.passHash) {
        throw new HttpError(404, 'Registered student not found.');
      }

      const newPassword = password(ctx.body.newPassword);

      u.passHash = sec.hashPassword(newPassword);
      u.sv += 1;

      store.audit(ctx.user.id, 'voter.reset_password', u.studentId);
      store.save();

      return { ok: true, message: 'Student password reset successfully.' };
    });


  route('POST', '/api/admin/voters/import', 'admin', (ctx) => {
    const rows = parseCsv(text(ctx.body.csv, 'CSV', 1, 500000));
    if (rows.length && /student/i.test(rows[0][0])) rows.shift(); // header row
    if (!rows.length) throw bad('The CSV has no data rows. Expected: studentId,name,email,department');
    const invites = [];
    let skipped = 0;
    for (const r of rows) {
      const studentId = (r[0] || '').trim().toUpperCase();
      const email = (r[2] || '').trim().toLowerCase();
      if (!/^[A-Z0-9._-]{3,30}$/.test(studentId) || !EMAIL_RE.test(email) || D().users.some((u) => u.studentId === studentId || u.email === email)) { skipped++; continue; }
      const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
      D().users.push({
        id: uid('usr'), studentId, name: (r[1] || '').trim().slice(0, 80) || studentId, email,
        department: (r[3] || '').trim().slice(0, 80) || 'General Student', role: 'voter', passHash: null,
        inviteHash: sec.sha256(inviteCode), sv: 0, disabled: false, createdAt: new Date().toISOString()
      });
      invites.push({ studentId, email, inviteCode });
    }
    store.audit(ctx.user.id, 'voter.import', `${invites.length} added, ${skipped} skipped`);
    store.save();
    return { imported: invites.length, skipped, invites };
  });

  route('PUT', '/api/admin/settings', 'admin', (ctx) => {
    D().settings.openRegistration = ctx.body.openRegistration === true;
    store.audit(ctx.user.id, 'settings.update', `openRegistration=${D().settings.openRegistration}`);
    store.save();
    return { settings: D().settings };
  });

  route('GET', '/api/admin/audit', 'admin', (ctx) => {
    const limit = Math.min(Number(ctx.query.get('limit')) || 200, 1000);
    return { audit: D().audit.slice(-limit).reverse(), ledger: ledger.verifyChain(store) };
  });

  route('GET', '/api/admin/ledger/verify', 'admin', () => ledger.verifyChain(store));

  route('GET', '/api/admin/elections/:id/export.csv', 'admin', (ctx) => {
    const r = computeResults(getElection(ctx.params.id));
    const lines = [['Position', 'Candidate', 'Party', 'Votes', 'Share %'].map(csvCell).join(',')];
    for (const p of r.positions) {
      for (const c of p.candidates) lines.push([p.title, c.name, c.party, c.votes, p.total ? ((c.votes / p.total) * 100).toFixed(1) : '0.0'].map(csvCell).join(','));
      lines.push([p.title, 'Abstain', '', p.abstain, p.total ? ((p.abstain / p.total) * 100).toFixed(1) : '0.0'].map(csvCell).join(','));
    }
    lines.push('', ['Turnout', `${r.turnout.voters} of ${r.turnout.eligible}`, `${r.turnout.percent}%`].map(csvCell).join(','));
    return { __raw: lines.join('\n'), type: 'text/csv; charset=utf-8', filename: 'election-results.csv' };
  });

  route('GET', '/api/admin/elections/:id/ledger.json', 'admin', (ctx) => {
    const e = getElection(ctx.params.id);
    return { __raw: JSON.stringify({ exportedAt: new Date().toISOString(), election: e.title, chain: ledger.verifyChain(store), ballots: D().ballots.filter((b) => b.electionId === e.id) }, null, 2), type: 'application/json; charset=utf-8', filename: 'ballot-ledger.json' };
  });

  /* =========================================================
     HTTP plumbing
     ========================================================= */
  const SECURITY_HEADERS = {
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin'
  };

  const sendJson = (res, status, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...extra });
    res.end(JSON.stringify(body));
  };

  const readBody = (req) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e6) { reject(new HttpError(413, 'Request too large.')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(bad('Request body must be valid JSON.')); }
    });
    req.on('error', reject);
  });

  async function handleApi(req, res, url) {
    try {
      const match = routes.map((r) => ({ r, m: r.method === req.method && r.re.exec(url.pathname) })).find((x) => x.m);
      if (!match) throw new HttpError(404, 'Unknown API endpoint.');
      const { r, m } = match;
      const ctx = { req, res, query: url.searchParams, params: {}, cookies: [], user: userFromRequest(req), body: {} };
      r.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });
      if (r.access !== 'public' && !ctx.user) throw new HttpError(401, 'Please sign in.');
      if (r.access === 'admin' && ctx.user.role !== 'admin') throw new HttpError(403, 'Administrator access required.');
      if (req.method !== 'GET') {
        // Mutations must be JSON: blocks cross-site form posts (CSRF), on top of SameSite=Strict cookies.
        if (!/^application\/json/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Content-Type must be application/json.');
        ctx.body = await readBody(req);
      }
      const out = await r.handler(ctx);
      if (out === STREAM) return;
      const extra = ctx.cookies.length ? { 'Set-Cookie': ctx.cookies } : {};
      if (out && out.__raw !== undefined) {
        res.writeHead(200, { 'Content-Type': out.type, 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...extra });
        return res.end(out.__raw);
      }
      sendJson(res, 200, out, extra);
    } catch (err) {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      console.error('Unhandled error:', err);
      sendJson(res, 500, { error: 'Internal server error.' });
    }
  }

  function serveStatic(req, res, url) {
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
    if (rel === '/') rel = '/index.html';
    const file = path.resolve(PUBLIC_DIR, '.' + rel);
    if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        return res.end('404 Not Found');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
      fs.createReadStream(file).pipe(res);
    });
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    serveStatic(req, res, url);
  });

  return {
    server, store, bootstrap,
    listen: (port) => new Promise((resolve) => server.listen(port, () => resolve(server.address().port))),
    close: () => new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const c of sseClients) c.res.end();
      sseClients.clear();
      server.close(() => resolve());
      if (server.closeAllConnections) server.closeAllConnections();
    })
  };
}

module.exports = { createApp };
