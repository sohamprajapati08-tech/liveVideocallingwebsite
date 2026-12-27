import crypto from 'node:crypto';
import { getDb } from '../database/index.js';

export async function createUser({ displayName }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await db.run(
    'INSERT INTO users (id, display_name, created_at) VALUES (?, ?, ?)',
    [id, displayName, createdAt]
  );
  return { id, display_name: displayName, created_at: createdAt };
}

export async function findUserById(id) {
  const db = getDb();
  return db.get('SELECT id, display_name, created_at FROM users WHERE id = ?', [id]);
}

export async function countUsers() {
  const db = getDb();
  const row = await db.get('SELECT COUNT(*) AS count FROM users');
  return Number(row?.count ?? 0);
}
