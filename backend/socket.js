import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { findValidRoomSession } from '../models/sessionModel.js';
import { findValidAdminSession } from '../models/adminModel.js';
import { findWaitingRequestById, verifyWaitingPollToken } from '../models/waitingRoomModel.js';
import { listActiveParticipants } from '../models/participantModel.js';
import { broadcastLiveStats, getLivePublicStats } from '../services/statsService.js';

function parseCookieValue(cookieHeader, name) {
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(';');
  for (const part of cookies) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function createSocketServer(httpServer) {
  const allowSet = new Set(env.allowedOrigins);

  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/+$/, '');
        if (allowSet.has(normalized)) return callback(null, true);
        if (!env.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
          return callback(null, true);
        }
        return callback(new Error('Socket origin not allowed'));
      },
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 10000,
  });

  io.on('connection', async (socket) => {
    // Send initial public stats snapshot on connection
    try {
      const stats = await getLivePublicStats();
      socket.emit('stats:update', stats);
    } catch {
      // ignore transient error
    }

    // Authenticated room join (uses backend-issued room sessionToken)
    socket.on('room:subscribe', async (payload = {}, ack) => {
      try {
        const { sessionToken } = payload;
        const session = await findValidRoomSession(sessionToken);
        if (!session) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Invalid room session.' });
          return;
        }

        const roomChannel = `room:${session.room_code}`;
        socket.join(roomChannel);
        socket.data.roomCode = session.room_code;
        socket.data.identity = session.identity;
        socket.data.isHost = Boolean(session.is_host);

        if (session.is_host) {
          socket.join(`host:${session.room_code}`);
        }

        const participants = await listActiveParticipants(session.room_id);
        socket.emit('participants:updated', { participants });
        io.to(roomChannel).emit('participants:updated', { participants });
        await broadcastLiveStats(io);

        if (typeof ack === 'function') {
          ack({ ok: true, roomCode: session.room_code, isHost: Boolean(session.is_host) });
        }
      } catch {
        if (typeof ack === 'function') ack({ ok: false, error: 'Subscription failed.' });
      }
    });

    // Waiting room guest notification channel (uses signed pollToken)
    socket.on('waiting-room:subscribe', async (payload = {}, ack) => {
      try {
        const { requestId, pollToken } = payload;
        if (!requestId || !pollToken) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Missing waiting token.' });
          return;
        }
        const request = await findWaitingRequestById(requestId);
        const valid = await verifyWaitingPollToken(request, pollToken);
        if (!valid) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Invalid waiting token.' });
          return;
        }
        socket.join(`wait:${requestId}`);
        if (typeof ack === 'function') ack({ ok: true, status: request.status });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, error: 'Failed to join waiting queue.' });
      }
    });

    // Admin live updates channel (authenticated by HttpOnly cookie or token)
    socket.on('admin:subscribe', async (payload = {}, ack) => {
      try {
        const cookieToken = parseCookieValue(socket.handshake.headers.cookie, 'sp_admin_session');
        const token = payload.token || cookieToken;
        const session = await findValidAdminSession(token);
        if (!session) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Admin auth required.' });
          return;
        }
        socket.join('admins');
        if (typeof ack === 'function') ack({ ok: true });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, error: 'Admin subscribe failed.' });
      }
    });

    // Lightweight presence indicator for media mute/camera states when SFU is offline
    socket.on('room:media-state', (payload = {}) => {
      const { roomCode, identity } = socket.data;
      if (!roomCode || !identity) return;
      io.to(`room:${roomCode}`).emit('room:media-state', {
        identity,
        micEnabled: Boolean(payload.micEnabled),
        camEnabled: Boolean(payload.camEnabled),
        screenSharing: Boolean(payload.screenSharing),
      });
    });

    socket.on('disconnect', () => {
      // Explicit leave uses HTTP API / LiveKit webhooks so brief refreshes don't eject users
    });
  });

  return io;
}
