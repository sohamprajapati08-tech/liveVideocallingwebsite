import { Router } from 'express';
import { env } from '../config/env.js';
import {
  ADMIN_COOKIE_NAME,
  extractAdminSessionToken,
  requireAdminAuth,
} from '../middleware/auth.js';
import { adminLoginLimiter } from '../middleware/rateLimit.js';
import { adminLoginBodySchema, validateBody } from '../middleware/validate.js';
import { sanitizeControlChars } from '../middleware/security.js';
import { revokeAdminSession } from '../models/adminModel.js';
import { findRoomById, listRooms } from '../models/roomModel.js';
import { listRoomEvents } from '../models/roomEventModel.js';
import { listRoomParticipantHistory } from '../models/participantModel.js';
import { listAbuseReports, updateAbuseReport } from '../models/abuseReportModel.js';
import {
  authenticateAdmin,
  getAdminDashboardData,
  getServerHealthDetails,
} from '../services/adminService.js';
import { kickParticipant, terminateRoom } from '../services/roomService.js';
import { broadcastLiveStats } from '../services/statsService.js';

const router = Router();

function isCrossSiteFrontend() {
  try {
    return new URL(env.appUrl).origin !== new URL(env.publicApiUrl).origin;
  } catch {
    return false;
  }
}

function cookieOptions() {
  const secure = env.isProd && env.requireHttps;
  const crossSite = secure && isCrossSiteFrontend();
  return {
    httpOnly: true,
    sameSite: crossSite ? 'none' : 'lax',
    secure,
    maxAge: env.admin.sessionTtlHours * 60 * 60 * 1000,
    path: '/',
  };
}

router.post('/login', adminLoginLimiter, validateBody(adminLoginBodySchema), async (req, res, next) => {
  try {
    const { username, password } = req.validatedBody;
    const result = await authenticateAdmin({
      username,
      password,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
    res.cookie(ADMIN_COOKIE_NAME, result.sessionToken, cookieOptions());
    res.json({
      admin: result.admin,
      expiresAt: result.expiresAt,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const token = extractAdminSessionToken(req);
    await revokeAdminSession(token);
    const { maxAge: _maxAge, ...clearOpts } = cookieOptions();
    res.clearCookie(ADMIN_COOKIE_NAME, clearOpts);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAdminAuth, (req, res) => {
  res.json({ admin: req.admin });
});

router.get('/dashboard', requireAdminAuth, async (_req, res, next) => {
  try {
    const data = await getAdminDashboardData();
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms', requireAdminAuth, async (req, res, next) => {
  try {
    const status = ['active', 'ended'].includes(req.query.status) ? req.query.status : null;
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 80) : '';
    const rooms = await listRooms({ status, search, limit: 150 });
    res.json({ rooms });
  } catch (err) {
    next(err);
  }
});

router.get('/reports', requireAdminAuth, async (req, res, next) => {
  try {
    const status = ['open', 'reviewing', 'resolved', 'dismissed'].includes(req.query.status)
      ? req.query.status
      : null;
    const abuseReports = await listAbuseReports({ status, limit: 150 });
    res.json({ abuseReports });
  } catch (err) {
    next(err);
  }
});

router.get('/health', requireAdminAuth, async (_req, res, next) => {
  try {
    const health = await getServerHealthDetails();
    res.json(health);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms/:roomId/details', requireAdminAuth, async (req, res, next) => {
  try {
    const room = await findRoomById(req.params.roomId);
    if (!room) return res.status(404).json({ error: 'Room not found.' });

    const [participants, events] = await Promise.all([
      listRoomParticipantHistory(room.id),
      listRoomEvents(room.id, 100),
    ]);
    res.json({
      room: {
        id: room.id,
        roomCode: room.room_code,
        title: room.title,
        status: room.status,
        hostIdentity: room.host_identity,
        createdAt: room.created_at,
        endedAt: room.ended_at,
      },
      participants,
      events,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomId/end', requireAdminAuth, async (req, res, next) => {
  try {
    const room = await findRoomById(req.params.roomId);
    if (!room) return res.status(404).json({ error: 'Room not found.' });

    const io = req.app.get('io');
    const result = await terminateRoom({
      room,
      actorIdentity: `admin:${req.admin.username}`,
      reason: 'ended_by_admin',
      io,
    });
    await broadcastLiveStats(io);
    if (io) io.to('admins').emit('admin:refresh');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomId/participants/:identity/remove', requireAdminAuth, async (req, res, next) => {
  try {
    const room = await findRoomById(req.params.roomId);
    if (!room) return res.status(404).json({ error: 'Room not found.' });

    const io = req.app.get('io');
    const result = await kickParticipant({
      room,
      actorIdentity: `admin:${req.admin.username}`,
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

router.patch('/reports/:reportId', requireAdminAuth, async (req, res, next) => {
  try {
    const { status, adminNote } = req.body ?? {};
    if (!['open', 'reviewing', 'resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid report status.' });
    }
    const updated = await updateAbuseReport(req.params.reportId, {
      status,
      adminNote: typeof adminNote === 'string' ? sanitizeControlChars(adminNote).slice(0, 500) : null,
    });
    if (!updated) return res.status(404).json({ error: 'Abuse report not found.' });

    const io = req.app.get('io');
    if (io) io.to('admins').emit('admin:refresh');
    res.json({ report: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
