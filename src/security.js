'use strict';
const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

const b64 = (s) => Buffer.from(s).toString('base64url');
const mac = (payload, secret) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

function signToken(data, secret, ttlSeconds) {
  const payload = b64(JSON.stringify({ ...data, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  return `${payload}.${mac(payload, secret)}`;
}

function verifyToken(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const good = mac(payload, secret);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > Date.now() / 1000 ? data : null;
  } catch { return null; }
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

class RateLimiter {
  constructor(max, windowMs) { this.max = max; this.win = windowMs; this.hits = new Map(); }
  _recent(key) {
    const now = Date.now();
    const arr = (this.hits.get(key) || []).filter((t) => now - t < this.win);
    this.hits.set(key, arr);
    if (this.hits.size > 20000) this.hits.clear();
    return arr;
  }
  blocked(key) { return this._recent(key).length >= this.max; }
  hit(key) { this._recent(key).push(Date.now()); }
  clear(key) { this.hits.delete(key); }
}

module.exports = { hashPassword, verifyPassword, signToken, verifyToken, sha256, RateLimiter };
