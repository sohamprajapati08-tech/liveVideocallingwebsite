import { Router } from 'express';
import {
  createRoomBodySchema,
  joinRoomBodySchema,
  validateBody,
} from '../middleware/validate.js';
import { roomCreateLimiter, roomJoinLimiter, waitingPollLimiter } from '../middleware/rateLimit.js';
import { requireRoomSession } from '../middleware/auth.js';
import { verifyCaptchaIfEnabled } from '../services/captchaService.js';
import {
  claimWaitingRoomStatus,
  createNewRoom,
  getPublicRoomInfo,
  joinExistingRoom,
  leaveRoomBySession,
  normalizeRoomCode,
  refreshParticipantLiveKitToken,
} from '../services/roomService.js';
import {
  findActiveParticipantByIdentity,
  listActiveParticipants,
  sanitizeParticipant,
} from '../models/participantModel.js';
import { listPendingWaitingRequests } from '../models/waitingRoomModel.js';
import { findRoomByCode, sanitizeRoom } from '../models/roomModel.js';
import { broadcastLiveStats } from '../services/statsService.js';

const router = Router();

// Create a new room (no phone number / login required)
router.post('/', roomCreateLimiter, validateBody(createRoomBodySchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    await verifyCaptchaIfEnabled({
      captchaToken: body.captchaToken,
      captchaAnswer: body.captchaAnswer,
      remoteIp: req.ip,
    });

    const result = await createNewRoom({
      displayName: body.displayName,
      title: body.title,
      isPublic: body.isPublic,
      waitingRoomEnabled: body.waitingRoomEnabled,
      password: body.password,
      maxParticipants: body.maxParticipants,
    });

    const io = req.app.get('io');
    await broadcastLiveStats(io);
    if (io) io.to('admins').emit('admin:refresh');

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Public metadata lookup for a room code (never leaks passwords or secrets)
router.get('/:roomCode', async (req, res, next) => {
  try {
    const info = await getPublicRoomInfo(req.params.roomCode);
    res.json(info);
  } catch (err) {
    next(err);
  }
});

// Join an existing room (may return admitted OR waiting status)
router.post(
  '/:roomCode/join',
  roomJoinLimiter,
  validateBody(joinRoomBodySchema),
  async (req, res, next) => {
    try {
      const body = req.validatedBody;
      await verifyCaptchaIfEnabled({
        captchaToken: body.captchaToken,
        captchaAnswer: body.captchaAnswer,
        remoteIp: req.ip,
      });

      const io = req.app.get('io');
      const result = await joinExistingRoom({
        rawCode: req.params.roomCode,
        displayName: body.displayName,
        password: body.password,
        io,
      });

      if (result.status === 'admitted') {
        await broadcastLiveStats(io);
        if (io) {
          io.to(`room:${result.room.roomCode}`).emit('participants:updated', {
            participants: await listActiveParticipants(result.room.id),
          });
          io.to('admins').emit('admin:refresh');
        }
      }

      res.status(result.status === 'waiting' ? 202 : 200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// Poll waiting room admission status & claim LiveKit token once approved
router.post('/:roomCode/waiting/:requestId/claim', waitingPollLimiter, async (req, res, next) => {
  try {
    const { pollToken } = req.body ?? {};
    const io = req.app.get('io');
    const result = await claimWaitingRoomStatus({
      rawCode: req.params.roomCode,
      requestId: req.params.requestId,
      pollToken,
    });

    if (result.status === 'admitted') {
      await broadcastLiveStats(io);
      if (io) {
        io.to(`room:${result.room.roomCode}`).emit('participants:updated', {
          participants: await listActiveParticipants(result.room.id),
        });
        io.to('admins').emit('admin:refresh');
      }
    }

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Get authenticated room state (participant list + host waiting room queue)
router.get('/:roomCode/state', requireRoomSession, async (req, res, next) => {
  try {
    const roomCode = normalizeRoomCode(req.params.roomCode);
    const room = await findRoomByCode(roomCode);
    if (!room) return res.status(404).json({ error: 'Room not found.' });

    const participants = await listActiveParticipants(room.id);
    const activeMe = await findActiveParticipantByIdentity(room.id, req.roomSession.identity);
    if (!activeMe) {
      return res.status(403).json({ error: 'You are no longer an active participant in this room.' });
    }
    const waitingRequests =
      req.roomSession.is_host ? await listPendingWaitingRequests(room.id) : [];

    res.json({
      room: sanitizeRoom(room),
      participant: sanitizeParticipant(activeMe),
      participants,
      waitingRequests,
    });
  } catch (err) {
    next(err);
  }
});

// Refresh short-lived LiveKit token for an active room session
router.post('/:roomCode/token', requireRoomSession, async (req, res, next) => {
  try {
    const data = await refreshParticipantLiveKitToken(req.roomSession);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Leave room cleanly
router.post('/:roomCode/leave', requireRoomSession, async (req, res, next) => {
  try {
    const io = req.app.get('io');
    await leaveRoomBySession(req.roomSession, io);
    await broadcastLiveStats(io);
    if (io) io.to('admins').emit('admin:refresh');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
