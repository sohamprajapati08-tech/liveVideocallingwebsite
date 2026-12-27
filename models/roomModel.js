import crypto from 'node:crypto';
import { getDb } from '../database/index.js';

const ROOM_COLUMNS = `
  id, room_code, title, host_identity, host_user_id, status,
  is_public, is_locked, waiting_room_enabled, password_hash,
  max_participants, default_can_publish_audio, default_can_publish_video,
  default_can_screen_share, created_at, last_activity_at, ended_at
`;

export function sanitizeRoom(room) {
  if (!room) return null;
  return {
    id: room.id,
    roomCode: room.room_code,
    title: room.title,
    hostIdentity: room.host_identity,
    status: room.status,
    isPublic: Boolean(room.is_public),
    isLocked: Boolean(room.is_locked),
    waitingRoomEnabled: Boolean(room.waiting_room_enabled),
    hasPassword: Boolean(room.password_hash),
    maxParticipants: Number(room.max_participants),
    defaultCanPublishAudio: Boolean(room.default_can_publish_audio),
    defaultCanPublishVideo: Boolean(room.default_can_publish_video),
    defaultCanScreenShare: Boolean(room.default_can_screen_share),
    createdAt: room.created_at,
    lastActivityAt: room.last_activity_at,
    endedAt: room.ended_at || null,
  };
}

export async function createRoom({
  roomCode,
  title,
  hostIdentity,
  hostUserId,
  isPublic = true,
  isLocked = false,
  waitingRoomEnabled = false,
  passwordHash = null,
  maxParticipants = 16,
  defaultCanPublishAudio = true,
  defaultCanPublishVideo = true,
  defaultCanScreenShare = true,
}) {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO rooms (
      id, room_code, title, host_identity, host_user_id, status,
      is_public, is_locked, waiting_room_enabled, password_hash,
      max_participants, default_can_publish_audio, default_can_publish_video,
      default_can_screen_share, created_at, last_activity_at
    ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      roomCode,
      title,
      hostIdentity,
      hostUserId || null,
      isPublic ? 1 : 0,
      isLocked ? 1 : 0,
      waitingRoomEnabled ? 1 : 0,
      passwordHash,
      maxParticipants,
      defaultCanPublishAudio ? 1 : 0,
      defaultCanPublishVideo ? 1 : 0,
      defaultCanScreenShare ? 1 : 0,
      now,
      now,
    ]
  );

  return findRoomById(id);
}

export async function findRoomById(id) {
  const db = getDb();
  return db.get(`SELECT ${ROOM_COLUMNS} FROM rooms WHERE id = ?`, [id]);
}

export async function findRoomByCode(roomCode) {
  const db = getDb();
  return db.get(`SELECT ${ROOM_COLUMNS} FROM rooms WHERE room_code = ?`, [roomCode]);
}

export async function updateRoom(id, fields) {
  const db = getDb();
  const allowed = {
    title: 'title',
    is_locked: 'is_locked',
    waiting_room_enabled: 'waiting_room_enabled',
    is_public: 'is_public',
    password_hash: 'password_hash',
    max_participants: 'max_participants',
    default_can_publish_audio: 'default_can_publish_audio',
    default_can_publish_video: 'default_can_publish_video',
    default_can_screen_share: 'default_can_screen_share',
    status: 'status',
    last_activity_at: 'last_activity_at',
    ended_at: 'ended_at',
  };

  const sets = [];
  const params = [];

  for (const [key, value] of Object.entries(fields)) {
    if (!(key in allowed)) continue;
    sets.push(`${allowed[key]} = ?`);
    params.push(value);
  }

  if (sets.length === 0) return findRoomById(id);

  params.push(id);
  await db.run(`UPDATE rooms SET ${sets.join(', ')} WHERE id = ?`, params);
  return findRoomById(id);
}

export async function touchRoomActivity(id) {
  const db = getDb();
  const now = new Date().toISOString();
  await db.run('UPDATE rooms SET last_activity_at = ? WHERE id = ?', [now, id]);
}

export async function endRoomById(id) {
  const now = new Date().toISOString();
  return updateRoom(id, { status: 'ended', ended_at: now, last_activity_at: now });
}

export async function listRooms({ status = null, search = '', limit = 50, offset = 0 } = {}) {
  const db = getDb();
  const conditions = [];
  const params = [];

  if (status === 'active' || status === 'ended') {
    conditions.push('r.status = ?');
    params.push(status);
  }
  if (search && search.trim()) {
    conditions.push('(LOWER(r.room_code) LIKE ? OR LOWER(r.title) LIKE ?)');
    const pattern = `%${search.trim().toLowerCase()}%`;
    params.push(pattern, pattern);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT
      r.id, r.room_code, r.title, r.host_identity, r.status,
      r.is_public, r.is_locked, r.waiting_room_enabled, r.password_hash,
      r.max_participants, r.created_at, r.last_activity_at, r.ended_at,
      COUNT(CASE WHEN p.status = 'active' AND p.left_at IS NULL THEN 1 END) AS active_participants,
      COUNT(p.id) AS total_participants
    FROM rooms r
    LEFT JOIN participants p ON p.room_id = r.id
    ${where}
    GROUP BY r.id
    ORDER BY r.created_at DESC
    LIMIT ? OFFSET ?
  `;
  params.push(limit, offset);

  const rows = await db.all(sql, params);
  return rows.map((row) => ({
    ...sanitizeRoom(row),
    activeParticipants: Number(row.active_participants ?? 0),
    totalParticipants: Number(row.total_participants ?? 0),
  }));
}

export async function getActiveRoomsForCleanup() {
  const db = getDb();
  return db.all(`
    SELECT
      r.id, r.room_code, r.created_at, r.last_activity_at,
      COUNT(CASE WHEN p.status = 'active' AND p.left_at IS NULL THEN 1 END) AS active_participants
    FROM rooms r
    LEFT JOIN participants p ON p.room_id = r.id
    WHERE r.status = 'active'
    GROUP BY r.id
  `);
}

export async function countRooms() {
  const db = getDb();
  const totalRow = await db.get('SELECT COUNT(*) AS count FROM rooms');
  const activeRow = await db.get("SELECT COUNT(*) AS count FROM rooms WHERE status = 'active'");
  return {
    total: Number(totalRow?.count ?? 0),
    active: Number(activeRow?.count ?? 0),
  };
}
