import crypto from 'node:crypto';
import { getDb } from '../database/index.js';
import { generateRawToken, hashToken } from './waitingRoomModel.js';

export async function findAdminByUsername(username) {
  const db = getDb();
  return db.get('SELECT * FROM admins WHERE username = ?', [username]);
}

export async function countAdmins() {
  const db = getDb();
  const row = await db.get('SELECT COUNT(*) AS count FROM admins');
  return Number(row?.count ?? 0);
}

export async function createAdmin({ username, passwordHash, role = 'admin' }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await db.run(
    'INSERT INTO admins (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
    [id, username, passwordHash, role, createdAt]
  );
  return { id, username, role, created_at: createdAt };
}

export async function updateAdminLastLogin(id) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run('UPDATE admins SET last_login_at = ? WHERE id = ?', [now, id]);
}

export async function createAdminSession({ adminId, ipAddress = null, userAgent = null, ttlHours = 8 }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();

  await db.run(
    `INSERT INTO admin_sessions (
      id, admin_id, token_hash, ip_address, user_agent, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, adminId, tokenHash, ipAddress, userAgent ? String(userAgent).slice(0, 255) : null, expiresAt, createdAt]
  );

  return { id, rawToken, expiresAt };
}

export async function findValidAdminSession(rawToken) {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = await db.get(
    `SELECT s.*, a.username, a.role
     FROM admin_sessions s
     JOIN admins a ON a.id = s.admin_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL`,
    [tokenHash]
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return row;
}

export async function revokeAdminSession(rawToken) {
  if (!rawToken) return;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const now = new Date().toISOString();
  await db.run('UPDATE admin_sessions SET revoked_at = ? WHERE token_hash = ?', [now, tokenHash]);
}
