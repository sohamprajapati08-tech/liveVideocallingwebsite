import { env } from '../config/env.js';
import { getActiveRoomsForCleanup } from '../models/roomModel.js';
import { terminateRoom } from './roomService.js';
import { broadcastLiveStats } from './statsService.js';

let cleanupTimer = null;

export async function runRoomCleanupPass(io) {
  const activeRooms = await getActiveRoomsForCleanup();
  const now = Date.now();
  const emptyMs = env.rooms.emptyTimeoutMinutes * 60 * 1000;
  const maxDurationMs = env.rooms.maxDurationHours * 60 * 60 * 1000;

  let cleanedCount = 0;

  for (const room of activeRooms) {
    const createdAtMs = new Date(room.created_at).getTime();
    const lastActivityMs = new Date(room.last_activity_at).getTime();
    const activeParticipants = Number(room.active_participants ?? 0);

    const isEmptyExpired = activeParticipants === 0 && now - lastActivityMs >= emptyMs;
    const isMaxDurationExpired = now - createdAtMs >= maxDurationMs;

    if (isEmptyExpired || isMaxDurationExpired) {
      await terminateRoom({
        room: { ...room, status: 'active' },
        actorIdentity: 'cleanup-worker',
        reason: isMaxDurationExpired ? 'max_duration_reached' : 'auto_cleanup',
        io,
      });
      cleanedCount += 1;
    }
  }

  if (cleanedCount > 0 && io) {
    await broadcastLiveStats(io);
  }
  return cleanedCount;
}

export function startCleanupScheduler(io) {
  if (cleanupTimer) return;
  const intervalMs = env.rooms.cleanupIntervalSeconds * 1000;
  cleanupTimer = setInterval(() => {
    runRoomCleanupPass(io).catch((err) => {
      console.error('[cleanup] Error during room cleanup pass:', err.message);
    });
  }, intervalMs);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }
}

export function stopCleanupScheduler() {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}
