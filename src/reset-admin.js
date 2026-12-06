
'use strict';

const path = require('path');
const { Store } = require('./src/db');
const sec = require('./src/security');

const store = new Store(path.join(__dirname, 'data', 'db.json'));
const admins = store.data.users.filter((u) => u.role === 'admin');

if (admins.length === 0) {
  console.error('No admin account found. No changes made.');
  process.exitCode = 1;
} else {
  const admin =
    admins.find((u) => u.studentId === 'ADMIN') || admins[0];

  const newPassword = process.env.NEW_ADMIN_PASSWORD;

  if (!newPassword || newPassword.length < 12) {
    console.error('Set a password of at least 12 characters first.');
    process.exitCode = 1;
  } else {
    admin.passHash = sec.hashPassword(newPassword);
    admin.sv = (admin.sv || 0) + 1;

    store.audit('system', 'admin.password_reset', admin.studentId);
    store.save();

    console.log('Admin password reset successfully.');
    console.log('Admin Student ID:', admin.studentId);
    console.log('Use your chosen password to sign in.');
  }
}
