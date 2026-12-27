import crypto from 'node:crypto';
import { getDb } from '../database/index.js';

export async function logRoomEvent({ roomId, eventType, actorIdentity = null, metadata = null }) {
  const db = getDb();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const metadataJson = metadata ? JSON.stringify(metadata) : null;

  await db.run(
    'INSERT INTO room_events (id, room_id, event_type, actor_identity, metadata_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [id, roomId, eventType, actorIdentity, metadataJson, createdAt]
  );

  return { id, roomId, eventType, actorIdentity, metadata, createdAt };
}

export async function listRoomEvents(roomId, limit = 100) {
  const db = getDb();
  const rows = await db.all(
    'SELECT * FROM room_events WHERE room_id = ? ORDER BY created_at DESC LIMIT ?',
    [roomId, limit]
  );
  return rows.map((row) => {
    let metadata = null;
    if (row.metadata_json) {
      try {
        metadata = JSON.parse(row.metadata_json);
      } catch {
        metadata = null;
      }
    }
    return {
      id: row.id,
      roomId: row.room_id,
      eventType: row.event_type,
      actorIdentity: row.actor_identity,
      metadata,
      createdAt: row.created_at,
    };
  });
}

export async function listRecentEvents(limit = 40) {
  const db = getDb();
  const rows = await db.all(
    `SELECT e.*, r.room_code
     FROM room_events e
     LEFT JOIN rooms r ON r.id = e.room_id
     ORDER BY e.created_at DESC
     LIMIT ?`,
    [limit]
  );
  return rows.map((row) => ({
    id: row.id,
    roomId: row.room_id,
    roomCode: row.room_code,
    eventType: row.event_type,
    actorIdentity: row.actor_identity,
    createdAt: row.created_at,
  }));
}

export async function getDailyRoomStats(days = 7) {
  const db = getDb();
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rooms = await db.all('SELECT created_at FROM rooms WHERE created_at >= ?', [since]);
  const participants = await db.all('SELECT joined_at FROM participants WHERE joined_at >= ?', [since]);

  const buckets = new Map();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    buckets.set(key, { date: key, rooms: 0, joins: 0 });
  }

  for (const row of rooms) {
    const key = String(row.created_at).slice(0, 10);
    if (buckets.has(key)) buckets.get(key).rooms += 1;
  }
  for (const row of participants) {
    const key = String(row.joined_at).slice(0, 10);
    if (buckets.has(key)) buckets.get(key).joins += 1;
  }

  return Array.from(buckets.values());
}
