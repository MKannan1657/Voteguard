'use strict';
/**
 * Tiny JSON-file datastore with atomic writes.
 * Good for a campus-scale deployment; swap for SQLite/Postgres by
 * re-implementing this one class (everything else uses store.data).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const uid = (prefix) => `${prefix}-${crypto.randomBytes(5).toString('hex')}`;

class Store {
  constructor(file) {
    this.memory = !file || file === ':memory:';
    this.file = file;
    if (!this.memory) fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = !this.memory && fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, 'utf8'))
      : this.empty();
    this.save();
  }

  empty() {
    return {
      users: [], elections: [], positions: [], candidates: [],
      participation: [],   // who voted where (NO choice stored)
      ballots: [],         // anonymous choices, hash-chained (NO voter stored)
      audit: [],
      settings: { openRegistration: true }
    };
  }

  save() {
    if (this.memory) return;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  audit(actor, action, detail = '') {
    this.data.audit.push({ id: uid('log'), at: new Date().toISOString(), actor, action, detail });
    if (this.data.audit.length > 5000) this.data.audit.splice(0, this.data.audit.length - 5000);
  }
}

module.exports = { Store, uid };
