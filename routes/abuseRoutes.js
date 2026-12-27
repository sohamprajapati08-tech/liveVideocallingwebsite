import { Router } from 'express';
import { abuseReportBodySchema, validateBody } from '../middleware/validate.js';
import { abuseReportLimiter } from '../middleware/rateLimit.js';
import { extractRoomSessionToken } from '../middleware/auth.js';
import { findValidRoomSession } from '../models/sessionModel.js';
import { findRoomByCode } from '../models/roomModel.js';
import { createAbuseReport } from '../models/abuseReportModel.js';
import { logRoomEvent } from '../models/roomEventModel.js';
import { normalizeRoomCode } from '../services/roomService.js';

const router = Router();

router.post('/', abuseReportLimiter, validateBody(abuseReportBodySchema), async (req, res, next) => {
  try {
    const body = req.validatedBody;
    const roomCode = normalizeRoomCode(body.roomCode);
    const room = await findRoomByCode(roomCode);

    const sessionToken = extractRoomSessionToken(req);
    const session = sessionToken ? await findValidRoomSession(sessionToken) : null;

    const report = await createAbuseReport({
      roomId: room ? room.id : null,
      roomCode,
      reporterName: body.reporterName,
      reporterIdentity: session ? session.identity : null,
      reportedIdentity: body.reportedIdentity || null,
      reason: body.reason,
      details: body.details || null,
    });

    if (room) {
      await logRoomEvent({
        roomId: room.id,
        eventType: 'abuse_reported',
        actorIdentity: session ? session.identity : null,
        metadata: { reportId: report.id, reason: report.reason },
      });
    }

    const io = req.app.get('io');
    if (io) {
      io.to('admins').emit('abuse:new', report);
      io.to('admins').emit('admin:refresh');
    }

    res.status(201).json({
      ok: true,
      reportId: report.id,
      message: 'Thank you. Your report has been logged for administrator review.',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
