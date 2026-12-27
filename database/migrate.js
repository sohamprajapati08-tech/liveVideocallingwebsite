import { closeDatabase, initDatabase } from './index.js';
import { env } from '../config/env.js';

async function main() {
  const db = await initDatabase();
  console.log(`[db:migrate] Migrations complete (${db.client}${db.client === 'sqlite' ? `: ${env.db.sqlitePath}` : ''}).`);
  await closeDatabase();
}

main().catch((err) => {
  console.error('[db:migrate] Failed:', err);
  process.exit(1);
});
