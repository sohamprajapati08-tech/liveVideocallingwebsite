import crypto from 'node:crypto';
import { getDb } from '../database/index.js';
import { generateRawToken, hashToken } from './waitingRoomModel.js';

export async function createRoomSession({ roomId, participantId, identity, isHost = false, ttlHours = 12 }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const rawToken = generateRawToken();
  const tokenHash = hashToken(rawToken);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();

  await db.run(
    `INSERT INTO room_sessions (
      id, room_id, participant_id, identity, is_host, token_hash, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, roomId, participantId, identity, isHost ? 1 : 0, tokenHash, expiresAt, createdAt]
  );

  return { id, rawToken, expiresAt };
}

export async function findValidRoomSession(rawToken) {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = await db.get(
    `SELECT s.*, p.display_name, p.status AS participant_status, r.room_code, r.status AS room_status
     FROM room_sessions s
     JOIN participants p ON p.id = s.participant_id
     JOIN rooms r ON r.id = s.room_id
     WHERE s.token_hash = ? AND s.revoked_at IS NULL`,
    [tokenHash]
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) return null;
  return row;
}

export async function revokeRoomSessionByParticipant(roomId, identity) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    'UPDATE room_sessions SET revoked_at = ? WHERE room_id = ? AND identity = ? AND revoked_at IS NULL',
    [now, roomId, identity]
  );
}

export async function revokeAllSessionsForRoom(roomId) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    'UPDATE room_sessions SET revoked_at = ? WHERE room_id = ? AND revoked_at IS NULL',
    [now, roomId]
  );
}
