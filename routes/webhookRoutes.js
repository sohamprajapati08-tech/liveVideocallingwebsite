import { Router } from 'express';
import { verifyAndParseWebhook } from '../services/livekitService.js';
import { findRoomByCode } from '../models/roomModel.js';
import { markParticipantLeft, listActiveParticipants } from '../models/participantModel.js';
import { logRoomEvent } from '../models/roomEventModel.js';
import { broadcastLiveStats } from '../services/statsService.js';

const router = Router();

router.post('/livekit', async (req, res) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '');
    const authHeader = req.get('Authorization');
    const event = await verifyAndParseWebhook(rawBody, authHeader);

    const io = req.app.get('io');
    const roomCode = event.room?.name;

    if (roomCode) {
      const room = await findRoomByCode(roomCode);
      if (room) {
        if (event.event === 'participant_left' && event.participant?.identity) {
          await markParticipantLeft(room.id, event.participant.identity, 'left');
          await logRoomEvent({
            roomId: room.id,
            eventType: 'livekit_participant_left',
            actorIdentity: event.participant.identity,
          });
          if (io) {
            io.to(`room:${room.room_code}`).emit('participants:updated', {
              participants: await listActiveParticipants(room.id),
            });
            await broadcastLiveStats(io);
          }
        } else if (event.event === 'participant_joined' && event.participant?.identity) {
          await logRoomEvent({
            roomId: room.id,
            eventType: 'livekit_participant_joined',
            actorIdentity: event.participant.identity,
          });
        } else if (event.event === 'room_finished') {
          await logRoomEvent({
            roomId: room.id,
            eventType: 'livekit_room_finished',
            actorIdentity: 'livekit-sfu',
          });
        }
      }
    }

    res.status(200).send('ok');
  } catch (err) {
    console.warn('[webhook] Rejected LiveKit webhook:', err.message);
    res.status(401).json({ error: 'Invalid webhook signature.' });
  }
});

export default router;
