'use strict';
const { uid } = require('./db');

const U = (id) => `https://images.unsplash.com/${id}?w=300&auto=format&fit=crop&q=80`;

const POSITIONS = [
  { title: 'Student Council President', candidates: [
    ['Elena Rostova', 'FutureForward Coalition', '#4f46e5', 'photo-1573496359142-b8d87734a5a2', 'Senior in Political Economics with 3 years in student senate. Champion of subsidized student healthcare and green transit.', '1. Expand 24/7 campus library spaces.\n2. Emergency micro-grant fund for student hardship.\n3. Transparent student fee allocation with quarterly audits.\n4. Universal free campus transit passes.'],
    ['Marcus Sterling', 'Civic Voice Alliance', '#059669', 'photo-1500648767791-00dcc994a43e', 'President of the Debate Union and Community Liaison. Focused on career mentorship and student enterprise incubators.', '1. Pair every student with an industry mentor by junior year.\n2. Student entrepreneurship seed grants up to $5,000.\n3. 40% organic local food procurement.\n4. Walk-in mental health clinic on North campus.'],
    ['Zainab Al-Hassan', 'Independent Vision', '#d97706', 'photo-1580489944761-15a19d654956', 'Bioengineering researcher and student rights advocate. Non-partisan platform focused on accessibility and lab funding.', '1. Raise research stipends.\n2. Wheelchair accessibility audit of the historic quad.\n3. Stigma-free campus food pantry.\n4. Fair student worker wage parity.']
  ]},
  { title: 'Vice President & Campus Welfare', candidates: [
    ['Lucas Vance', 'FutureForward Coalition', '#4f46e5', 'photo-1534528741775-53994a69daeb', 'Psychology junior and peer counselor. Dedicated to mental health reform and affordable student housing.', '1. Counseling wait times under 48 hours.\n2. Tenant legal defense for unfair evictions.\n3. Sensory-quiet zones in major academic halls.'],
    ['Priya Nair', 'Civic Voice Alliance', '#059669', 'photo-1544005313-94ddf0286df2', 'Pre-law junior with extensive community organizing background. Fighting for international student legal aid.', '1. International student emergency travel fund.\n2. Flexible hybrid attendance for students with care obligations.\n3. Free wellness products campus-wide.']
  ]},
  { title: 'Director of Technology & Innovation', candidates: [
    ['David "Kai" Tanaka', 'Innovation First', '#2563eb', 'photo-1507003211169-0a1dd7228f2d', 'Computer Science major, open-source contributor and hackathon organizer. Passionate about digital transparency.', '1. Open-source student portal API.\n2. Wi-Fi 6 upgrade for outdoor quads.\n3. Free GPU compute for student AI research.\n4. Mobile student ID in Apple/Google Wallet.'],
    ['Amina Yusuf', 'Tech For Equity', '#9333ea', 'photo-1531746020798-e6953c6e8e04', 'Data Science student and founder of Women in STEM Chapter. Advancing digital literacy and hardware loaners.', '1. Expanded laptop and tablet loaner program.\n2. Free cloud and security certification vouchers.\n3. Ethical AI policy protecting student research.']
  ]}
];

function seedDemo(store) {
  const d = store.data;
  const now = Date.now();
  const election = {
    id: uid('el'),
    title: '2026 Student Government General Election',
    description: 'Elect your Student Council leadership for the 2026-27 academic year. One ballot per position; ballots are secret and final.',
    status: 'open',
    startsAt: new Date(now - 3600e3).toISOString(),
    endsAt: new Date(now + 7 * 86400e3).toISOString(),
    showLiveResults: true,
    createdAt: new Date(now).toISOString()
  };
  d.elections.push(election);
  for (const p of POSITIONS) {
    const pos = { id: uid('pos'), electionId: election.id, title: p.title, description: '' };
    d.positions.push(pos);
    for (const [name, party, partyColor, photo, bio, manifesto] of p.candidates) {
      d.candidates.push({ id: uid('cand'), electionId: election.id, positionId: pos.id, name, party, partyColor, avatarUrl: U(photo), bio, manifesto });
    }
  }
  store.audit('system', 'seed.demo', 'Demo election created');
  store.save();
}

module.exports = { seedDemo };
