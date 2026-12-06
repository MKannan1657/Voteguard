# VoteGuard — Online Voting System (v2, full-stack)

Live Demo:  https://voteguard-n7rh.onrender.com
A web-based online voting platform designed to make the voting process simple, secure, and transparent.

Upgrade of the localStorage demo into a real client/server application. **Zero npm dependencies** (Node 18+).

## Quick start
```bash
npm start            # http://localhost:3000
npm test             # 15 API/security tests
```
On first run the console prints the **admin Student ID (`ADMIN`) and a random password** (shown once).
To choose your own: `ADMIN_PASSWORD='your-long-password' npm start` (first run only).
A demo election (your original 3 positions / 7 candidates, zero votes) is created automatically.

## What is new compared with the demo
| Demo | v2 |
|---|---|
| Data in browser localStorage | Node server + JSON-file database (`data/db.json`), atomic writes |
| Anyone could switch voter / "admin123" | Real accounts (scrypt password hashes), signed HttpOnly session cookies, rate-limited login |
| Fake checksum | Real SHA-256 **hash-chained ledger**; admin can re-verify the whole chain |
| Votes tied to voter in one record | **Secret ballot**: "who voted" and "what was chosen" are separate, unlinked records |
| One hard-coded election | Multiple elections: Draft → Open → Closed, schedule window, live-results switch |
| Admin edited vote counts | Counts are computed from ballots only; ballot is locked once an election opens |
| innerHTML with raw data (XSS risk) | Auto-escaping templates, no inline handlers |
| Manual refresh | Live results via Server-Sent Events |

## Features
**Voters:** register / sign in, browse elections, read platforms, confirm-before-cast, abstain option, one ballot per position (enforced server-side), printable receipt, receipt verification page, live or final results with turnout gauge.
**Admins:** dashboard & turnout, election CRUD + lifecycle, ballot builder (positions + candidates CRUD), voter management (disable, promote, reset password), **CSV voter-roll import with one-time invite codes**, open/closed registration, results CSV + ledger JSON export, audit log, integrity check.

## Project layout
```
server.js            entry point
src/app.js           HTTP server, routes, auth, voting, admin API
src/db.js            JSON datastore (swap for SQLite/Postgres here)
src/security.js      scrypt, signed tokens, rate limiter
src/ledger.js        hash-chained ballot ledger
src/seed.js          demo election
public/              index.html, css/styles.css, js/{lib,charts,views,admin,app}.js
tests/api.test.js    node:test suite
```

## Security model (and honest limits)
- Passwords: scrypt + per-user salt. Sessions: HMAC-signed, 8 h, HttpOnly + SameSite=Strict. Mutations require `application/json` (CSRF defence).
- Receipts live only in the voter's browser; the server cannot tell which ballot is yours. Anyone with a receipt ID can see what it recorded.
- Participation and ballot records are unlinked, but an administrator with raw database access could still correlate **timestamps**. For high-stakes elections add batching/shuffling or cryptographic mixing.
- The ledger is tamper-*evident*, not tamper-proof: someone with file access could rewrite the whole chain. Periodically publish the head hash (shown in the ledger export) somewhere independent.
- Use HTTPS in production and set `COOKIE_SECURE=1` (and `TRUST_PROXY=1` behind a reverse proxy). Back up `data/`.
- Email-based verification / password reset is not included (no mail server); the invite-code roll import is the identity check.

## Configuration (env vars)
`PORT`, `DATA_FILE`, `ADMIN_STUDENT_ID`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `COOKIE_SECURE`, `TRUST_PROXY`.
