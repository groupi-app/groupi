import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { recordEmergency } from './promotion.mjs';

const [ledger, candidate, authorizationFile] = process.argv.slice(2);
if (!isAbsolute(ledger ?? '') || !isAbsolute(authorizationFile ?? ''))
  throw new Error(
    'Supply the absolute incident ledger path, candidate SHA and authorization file.'
  );

const { status, ...authorization } = JSON.parse(
  readFileSync(authorizationFile, 'utf8')
);
const db = new DatabaseSync(ledger);
try {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS promotion_emergencies (
      approval TEXT PRIMARY KEY,
      receipt TEXT NOT NULL
    );
    BEGIN IMMEDIATE;
  `);
  const history = db
    .prepare('SELECT approval FROM promotion_emergencies')
    .all();
  const receipt = recordEmergency({
    sha: candidate,
    status,
    authorization,
    history,
  });
  db.prepare(
    'INSERT INTO promotion_emergencies (approval, receipt) VALUES (?, ?)'
  ).run(
    receipt.approval,
    JSON.stringify({ ...receipt, recordedAt: new Date().toISOString() })
  );
  db.exec('COMMIT');
  console.log('Recorded one-time authorization for ' + candidate);
} finally {
  db.close();
}
