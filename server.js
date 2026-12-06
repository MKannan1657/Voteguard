'use strict';
const path = require('path');
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const app = createApp({ dataFile: process.env.DATA_FILE || path.join(__dirname, 'data', 'db.json') });

app.listen(PORT).then((port) => {
  console.log('\n=======================================================');
  console.log('  VoteGuard Online Voting System');
  console.log('-------------------------------------------------------');
  console.log(`  URL:  http://localhost:${port}`);
  if (app.bootstrap) {
    console.log('\n  First run: administrator account created');
    console.log(`  Student ID: ${app.bootstrap.studentId}`);
    console.log(`  Password:   ${app.bootstrap.password}${app.bootstrap.generated ? '   (random - save it now, it is shown once)' : ''}`);
  }
  console.log('=======================================================\n');
});

process.on('SIGINT', () => app.close().then(() => process.exit(0)));
