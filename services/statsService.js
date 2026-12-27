import { countRooms } from '../models/roomModel.js';
import { countTotalActiveParticipants, countTotalParticipantJoins } from '../models/participantModel.js';
import { env } from '../config/env.js';

export async function getLivePublicStats() {
  const [rooms, activeParticipants, totalSessions] = await Promise.all([
    countRooms(),
    countTotalActiveParticipants(),
    countTotalParticipantJoins(),
  ]);

  return {
    activeRooms: rooms.active,
    totalRooms: rooms.total,
    activeParticipants,
    totalSessions,
    maxParticipantsPerRoom: env.rooms.absoluteMaxParticipants,
    updatedAt: new Date().toISOString(),
  };
}

export async function broadcastLiveStats(io) {
  if (!io) return;
  try {
    const stats = await getLivePublicStats();
    io.emit('stats:update', stats);
  } catch (err) {
    console.error('[stats] Failed to broadcast live stats:', err.message);
  }
}
