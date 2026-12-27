import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { closeDatabase, initDatabase } from './index.js';
import { env } from '../config/env.js';

async function main() {
  const username = env.admin.username;
  const password = env.admin.password;

  if (!username || !password || password.startsWith('replace-with-') || password.length < 10) {
    console.error(
      '[db:seed-admin] Set ADMIN_USERNAME and a strong ADMIN_PASSWORD (>= 10 characters) in .env before running this script.'
    );
    process.exit(1);
  }

  const db = await initDatabase();
  const existing = await db.get('SELECT id, username FROM admins WHERE username = ?', [username]);
  const passwordHash = await bcrypt.hash(password, 12);
  const now = new Date().toISOString();

  if (existing) {
    await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', [passwordHash, existing.id]);
    console.log(`[db:seed-admin] Updated password for admin "${username}".`);
  } else {
    const id = crypto.randomUUID();
    await db.run(
      'INSERT INTO admins (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, username, passwordHash, 'admin', now]
    );
    console.log(`[db:seed-admin] Created admin account "${username}".`);
  }

  await closeDatabase();
}

main().catch((err) => {
  console.error('[db:seed-admin] Failed:', err);
  process.exit(1);
});
