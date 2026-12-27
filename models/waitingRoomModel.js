import crypto from 'node:crypto';
import { getDb } from '../database/index.js';

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function generateRawToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export async function createWaitingRoomRequest({ roomId, identity, displayName }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const pollToken = generateRawToken();
  const pollTokenHash = hashToken(pollToken);
  const createdAt = new Date().toISOString();

  await db.run(
    `INSERT INTO waiting_room_requests (
      id, room_id, identity, display_name, status, poll_token_hash, created_at
    ) VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
    [id, roomId, identity, displayName, pollTokenHash, createdAt]
  );

  return { id, roomId, identity, displayName, status: 'pending', pollToken, createdAt };
}

export async function findWaitingRequestById(id) {
  const db = getDb();
  return db.get('SELECT * FROM waiting_room_requests WHERE id = ?', [id]);
}

export async function listPendingWaitingRequests(roomId) {
  const db = getDb();
  const rows = await db.all(
    "SELECT id, room_id, identity, display_name, status, created_at FROM waiting_room_requests WHERE room_id = ? AND status = 'pending' ORDER BY created_at ASC",
    [roomId]
  );
  return rows.map((row) => ({
    id: row.id,
    roomId: row.room_id,
    identity: row.identity,
    displayName: row.display_name,
    status: row.status,
    createdAt: row.created_at,
  }));
}

export async function resolveWaitingRequest(id, roomId, status) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    'UPDATE waiting_room_requests SET status = ?, resolved_at = ? WHERE id = ? AND room_id = ?',
    [status, now, id, roomId]
  );
  return findWaitingRequestById(id);
}

export async function markWaitingRequestConsumed(id, roomId) {
  const db = getDb();
  return db.run(
    "UPDATE waiting_room_requests SET status = 'consumed' WHERE id = ? AND room_id = ? AND status = 'approved'",
    [id, roomId]
  );
}

export async function verifyWaitingPollToken(request, pollToken) {
  if (!request || !pollToken) return false;
  const candidate = Buffer.from(hashToken(pollToken), 'hex');
  const stored = Buffer.from(request.poll_token_hash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}
