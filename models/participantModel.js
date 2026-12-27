import crypto from 'node:crypto';
import { getDb } from '../database/index.js';

export function sanitizeParticipant(p) {
  if (!p) return null;
  return {
    id: p.id,
    roomId: p.room_id,
    identity: p.identity,
    displayName: p.display_name,
    isHost: Boolean(p.is_host),
    status: p.status,
    canPublishAudio: Boolean(p.can_publish_audio),
    canPublishVideo: Boolean(p.can_publish_video),
    canScreenShare: Boolean(p.can_screen_share),
    joinedAt: p.joined_at,
    leftAt: p.left_at || null,
  };
}

export async function createParticipant({
  roomId,
  userId,
  identity,
  displayName,
  isHost = false,
  canPublishAudio = true,
  canPublishVideo = true,
  canScreenShare = true,
}) {
  const db = getDb();
  const id = crypto.randomUUID();
  const joinedAt = new Date().toISOString();

  await db.run(
    `INSERT INTO participants (
      id, room_id, user_id, identity, display_name, is_host, status,
      can_publish_audio, can_publish_video, can_screen_share, joined_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
    [
      id,
      roomId,
      userId || null,
      identity,
      displayName,
      isHost ? 1 : 0,
      canPublishAudio ? 1 : 0,
      canPublishVideo ? 1 : 0,
      canScreenShare ? 1 : 0,
      joinedAt,
    ]
  );

  return findParticipantById(id);
}

export async function findParticipantById(id) {
  const db = getDb();
  return db.get('SELECT * FROM participants WHERE id = ?', [id]);
}

export async function findActiveParticipantByIdentity(roomId, identity) {
  const db = getDb();
  return db.get(
    "SELECT * FROM participants WHERE room_id = ? AND identity = ? AND status = 'active' AND left_at IS NULL",
    [roomId, identity]
  );
}

export async function findAnyParticipantByIdentity(roomId, identity) {
  const db = getDb();
  return db.get(
    'SELECT * FROM participants WHERE room_id = ? AND identity = ? ORDER BY joined_at DESC LIMIT 1',
    [roomId, identity]
  );
}

export async function listActiveParticipants(roomId) {
  const db = getDb();
  const rows = await db.all(
    "SELECT * FROM participants WHERE room_id = ? AND status = 'active' AND left_at IS NULL ORDER BY is_host DESC, joined_at ASC",
    [roomId]
  );
  return rows.map(sanitizeParticipant);
}

export async function listAllActiveParticipants({ limit = 100 } = {}) {
  const db = getDb();
  const rows = await db.all(
    `SELECT p.*, r.room_code, r.title AS room_title
     FROM participants p
     JOIN rooms r ON r.id = p.room_id
     WHERE p.status = 'active' AND p.left_at IS NULL AND r.status = 'active'
     ORDER BY p.joined_at DESC
     LIMIT ?`,
    [limit]
  );
  return rows.map((row) => ({
    ...sanitizeParticipant(row),
    roomCode: row.room_code,
    roomTitle: row.room_title,
  }));
}

export async function listRoomParticipantHistory(roomId) {
  const db = getDb();
  const rows = await db.all(
    'SELECT * FROM participants WHERE room_id = ? ORDER BY joined_at DESC LIMIT 200',
    [roomId]
  );
  return rows.map(sanitizeParticipant);
}

export async function countActiveParticipantsInRoom(roomId) {
  const db = getDb();
  const row = await db.get(
    "SELECT COUNT(*) AS count FROM participants WHERE room_id = ? AND status = 'active' AND left_at IS NULL",
    [roomId]
  );
  return Number(row?.count ?? 0);
}

export async function countTotalActiveParticipants() {
  const db = getDb();
  const row = await db.get(
    `SELECT COUNT(*) AS count
     FROM participants p
     JOIN rooms r ON r.id = p.room_id
     WHERE p.status = 'active' AND p.left_at IS NULL AND r.status = 'active'`
  );
  return Number(row?.count ?? 0);
}

export async function countTotalParticipantJoins() {
  const db = getDb();
  const row = await db.get('SELECT COUNT(*) AS count FROM participants');
  return Number(row?.count ?? 0);
}

export async function markParticipantLeft(roomId, identity, status = 'left') {
  const db = getDb();
  const now = new Date().toISOString();
  const finalStatus = status === 'removed' ? 'removed' : 'left';
  await db.run(
    "UPDATE participants SET status = ?, left_at = ? WHERE room_id = ? AND identity = ? AND left_at IS NULL",
    [finalStatus, now, roomId, identity]
  );
}

export async function markParticipantRemovedById(roomId, participantId) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    "UPDATE participants SET status = 'removed', left_at = ? WHERE room_id = ? AND id = ?",
    [now, roomId, participantId]
  );
}

export async function closeAllParticipantsInRoom(roomId) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run(
    "UPDATE participants SET status = 'left', left_at = ? WHERE room_id = ? AND left_at IS NULL",
    [now, roomId]
  );
}

export async function updateParticipantPermissions(roomId, identity, perms) {
  const db = getDb();
  const sets = [];
  const params = [];

  if (typeof perms.canPublishAudio === 'boolean') {
    sets.push('can_publish_audio = ?');
    params.push(perms.canPublishAudio ? 1 : 0);
  }
  if (typeof perms.canPublishVideo === 'boolean') {
    sets.push('can_publish_video = ?');
    params.push(perms.canPublishVideo ? 1 : 0);
  }
  if (typeof perms.canScreenShare === 'boolean') {
    sets.push('can_screen_share = ?');
    params.push(perms.canScreenShare ? 1 : 0);
  }

  if (sets.length === 0) return findAnyParticipantByIdentity(roomId, identity);

  params.push(roomId, identity);
  await db.run(
    `UPDATE participants SET ${sets.join(', ')} WHERE room_id = ? AND identity = ? AND left_at IS NULL`,
    params
  );
  return findActiveParticipantByIdentity(roomId, identity);
}
