'use strict';
/**
 * Tamper-evident ballot ledger. Every ballot stores the SHA-256 of
 * (previous hash + its own contents). Editing or deleting any past ballot
 * breaks every hash after it, which verifyChain() detects.
 */
const crypto = require('crypto');
const GENESIS = '0'.repeat(64);

const digest = (b) =>
  crypto.createHash('sha256')
    .update([b.prevHash, b.index, b.receiptId, b.electionId, b.positionId, b.candidateId ?? 'ABSTAIN', b.timestamp].join('|'))
    .digest('hex');

function appendBallot(store, { electionId, positionId, candidateId }) {
  const ballots = store.data.ballots;
  const prev = ballots[ballots.length - 1];
  let receiptId;
  do {
    const r = crypto.randomBytes(8).toString('hex').toUpperCase();
    receiptId = `VG-${r.slice(0, 4)}-${r.slice(4, 8)}-${r.slice(8, 12)}-${r.slice(12)}`;
  } while (ballots.some((b) => b.receiptId === receiptId));
  const ballot = {
    index: prev ? prev.index + 1 : 0,
    receiptId, electionId, positionId,
    candidateId: candidateId ?? null,
    timestamp: new Date().toISOString(),
    prevHash: prev ? prev.hash : GENESIS
  };
  ballot.hash = digest(ballot);
  ballots.push(ballot);
  return ballot;
}

function verifyChain(store) {
  const ballots = store.data.ballots;
  let prevHash = GENESIS;
  for (let i = 0; i < ballots.length; i++) {
    const b = ballots[i];
    if (b.index !== i || b.prevHash !== prevHash || digest(b) !== b.hash) {
      return { valid: false, length: ballots.length, brokenAt: i };
    }
    prevHash = b.hash;
  }
  return { valid: true, length: ballots.length, head: prevHash, brokenAt: null };
}

module.exports = { appendBallot, verifyChain, GENESIS };
