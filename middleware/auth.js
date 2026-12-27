import { findValidRoomSession } from '../models/sessionModel.js';
import { findValidAdminSession } from '../models/adminModel.js';
import { findRoomByCode } from '../models/roomModel.js';

export const ADMIN_COOKIE_NAME = 'sp_admin_session';

export function extractRoomSessionToken(req) {
  const header = req.headers['x-room-session'];
  if (typeof header === 'string' && header.trim()) return header.trim();

  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

export function extractAdminSessionToken(req) {
  const cookieToken = req.cookies?.[ADMIN_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim()) return cookieToken.trim();

  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

export async function requireRoomSession(req, res, next) {
  try {
    const token = extractRoomSessionToken(req);
    const session = await findValidRoomSession(token);
    if (!session) {
      return res.status(401).json({ error: 'Valid room session is required.' });
    }

    if (req.params.roomCode) {
      const normalized = String(req.params.roomCode).trim().toUpperCase();
      if (session.room_code !== normalized) {
        return res.status(403).json({ error: 'Session does not belong to this room.' });
      }
    }

    req.roomSession = session;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function requireHostSession(req, res, next) {
  try {
    const token = extractRoomSessionToken(req);
    const session = await findValidRoomSession(token);
    if (!session) {
      return res.status(401).json({ error: 'Valid host session is required.' });
    }

    const roomCode = req.params.roomCode ? String(req.params.roomCode).trim().toUpperCase() : session.room_code;
    const room = await findRoomByCode(roomCode);
    if (!room) {
      return res.status(404).json({ error: 'Room not found.' });
    }

    if (session.room_id !== room.id || !session.is_host || session.identity !== room.host_identity) {
      return res.status(403).json({ error: 'Only the room host can perform this action.' });
    }

    req.roomSession = session;
    req.room = room;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function requireAdminAuth(req, res, next) {
  try {
    const token = extractAdminSessionToken(req);
    const session = await findValidAdminSession(token);
    if (!session) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    req.adminSession = session;
    req.admin = {
      id: session.admin_id,
      username: session.username,
      role: session.role,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}
