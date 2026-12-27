import { Router } from 'express';
import { requireHostSession } from '../middleware/auth.js';
import {
  permissionsBodySchema,
  roomSettingsBodySchema,
  validateBody,
} from '../middleware/validate.js';
import {
  changeParticipantPermissions,
  decideWaitingRequest,
  kickParticipant,
  muteParticipant,
  terminateRoom,
  updateHostRoomSettings,
} from '../services/roomService.js';
import { listPendingWaitingRequests } from '../models/waitingRoomModel.js';
import { broadcastLiveStats } from '../services/statsService.js';

const router = Router();

function ensureRoomActive(req, res, next) {
  if (req.room.status !== 'active') {
    return res.status(410).json({ error: 'This room has already ended.' });
  }
  return next();
}

// Update room lock / waiting room / default permissions / capacity (host only)
router.patch(
  '/:roomCode/settings',
  requireHostSession,
  ensureRoomActive,
  validateBody(roomSettingsBodySchema),
  async (req, res, next) => {
    try {
      const io = req.app.get('io');
      const room = await updateHostRoomSettings({
        room: req.room,
        actorIdentity: req.roomSession.identity,
        settings: req.validatedBody,
        io,
      });
      res.json({ room });
    } catch (err) {
      next(err);
    }
  }
);

// List waiting room requests (host only)
router.get('/:roomCode/waiting', requireHostSession, ensureRoomActive, async (req, res, next) => {
  try {
    const requests = await listPendingWaitingRequests(req.room.id);
    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

// Approve or deny a waiting room request (host only)
router.post('/:roomCode/waiting/:requestId/:decision', requireHostSession, ensureRoomActive, async (req, res, next) => {
  try {
    const { requestId, decision } = req.params;
    if (decision !== 'approve' && decision !== 'deny') {
      return res.status(400).json({ error: 'Decision must be approve or deny.' });
    }
    const io = req.app.get('io');
    const result = await decideWaitingRequest({
      room: req.room,
      actorIdentity: req.roomSession.identity,
      requestId,
      decision,
      io,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Mute / unmute a participant (host only)
router.post('/:roomCode/participants/:identity/mute', requireHostSession, ensureRoomActive, async (req, res, next) => {
  try {
    const muted = req.body?.muted !== false;
    const io = req.app.get('io');
    const result = await muteParticipant({
      room: req.room,
      actorIdentity: req.roomSession.identity,
      targetIdentity: req.params.identity,
      muted,
      io,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Update participant media permissions (host only)
router.patch(
  '/:roomCode/participants/:identity/permissions',
  requireHostSession,
  ensureRoomActive,
  validateBody(permissionsBodySchema),
  async (req, res, next) => {
    try {
      const io = req.app.get('io');
      const result = await changeParticipantPermissions({
        room: req.room,
        actorIdentity: req.roomSession.identity,
        targetIdentity: req.params.identity,
        permissions: req.validatedBody,
        io,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// Remove a participant from the room (host only)
router.post('/:roomCode/participants/:identity/remove', requireHostSession, ensureRoomActive, async (req, res, next) => {
  try {
    const io = req.app.get('io');
    const result = await kickParticipant({
      room: req.room,
      actorIdentity: req.roomSession.identity,
      targetIdentity: req.params.identity,
      io,
    });
    await broadcastLiveStats(io);
    if (io) io.to('admins').emit('admin:refresh');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// End room for all participants (host only)
router.post('/:roomCode/end', requireHostSession, async (req, res, next) => {
  try {
    const io = req.app.get('io');
    const result = await terminateRoom({
      room: req.room,
      actorIdentity: req.roomSession.identity,
      reason: 'ended_by_host',
      io,
    });
    await broadcastLiveStats(io);
    if (io) io.to('admins').emit('admin:refresh');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
