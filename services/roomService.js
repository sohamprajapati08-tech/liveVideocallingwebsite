import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { httpError } from '../middleware/errorHandler.js';
import { createUser } from '../models/userModel.js';
import {
  createRoom,
  endRoomById,
  findRoomByCode,
  sanitizeRoom,
  touchRoomActivity,
  updateRoom,
} from '../models/roomModel.js';
import {
  closeAllParticipantsInRoom,
  countActiveParticipantsInRoom,
  createParticipant,
  findActiveParticipantByIdentity,
  listActiveParticipants,
  markParticipantLeft,
  sanitizeParticipant,
  updateParticipantPermissions,
} from '../models/participantModel.js';
import {
  createRoomSession,
  revokeAllSessionsForRoom,
  revokeRoomSessionByParticipant,
} from '../models/sessionModel.js';
import { logRoomEvent } from '../models/roomEventModel.js';
import {
  createWaitingRoomRequest,
  findWaitingRequestById,
  listPendingWaitingRequests,
  markWaitingRequestConsumed,
  resolveWaitingRequest,
  verifyWaitingPollToken,
} from '../models/waitingRoomModel.js';
import {
  createLiveKitParticipantToken,
  deleteLiveKitRoom,
  ensureLiveKitRoom,
  muteLiveKitParticipantAudio,
  removeLiveKitParticipant,
  updateLiveKitParticipantPermissions,
} from './livekitService.js';

// Unambiguous Crockford-like alphabet (no 0/O/1/I/L) -> 31^12 ≈ 7.9e17 (~59.5 bits of entropy)
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateRoomCode() {
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeRoomCode(input) {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (!cleaned.includes('-') && cleaned.length === 12) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 8)}-${cleaned.slice(8, 12)}`;
  }
  return cleaned;
}

export function generateParticipantIdentity(displayName, isHost = false) {
  const slug = String(displayName || 'guest')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 14) || 'guest';
  const rand = crypto.randomBytes(6).toString('hex');
  return `${isHost ? 'host' : 'usr'}-${slug}-${rand}`;
}

export function buildInviteUrl(roomCode) {
  return `${env.appUrl}/room/${encodeURIComponent(roomCode)}`;
}

async function generateUniqueRoomCode() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateRoomCode();
    const existing = await findRoomByCode(code);
    if (!existing) return code;
  }
  throw httpError(503, 'Unable to allocate a unique room code. Please retry.');
}

function clampMaxParticipants(requested) {
  const fallback = env.rooms.defaultMaxParticipants;
  if (!requested) return Math.min(fallback, env.rooms.absoluteMaxParticipants);
  return Math.min(Math.max(2, requested), env.rooms.absoluteMaxParticipants);
}

export async function createNewRoom({
  displayName,
  title,
  isPublic = true,
  waitingRoomEnabled = false,
  password,
  maxParticipants,
}) {
  const roomCode = await generateUniqueRoomCode();
  const hostUser = await createUser({ displayName });
  const hostIdentity = generateParticipantIdentity(displayName, true);
  const passwordHash = password ? await bcrypt.hash(password, 10) : null;
  const effectiveMax = clampMaxParticipants(maxParticipants);

  const room = await createRoom({
    roomCode,
    title: title || `${displayName}'s Room`,
    hostIdentity,
    hostUserId: hostUser.id,
    isPublic: Boolean(isPublic),
    isLocked: false,
    waitingRoomEnabled: Boolean(waitingRoomEnabled),
    passwordHash,
    maxParticipants: effectiveMax,
  });

  const participant = await createParticipant({
    roomId: room.id,
    userId: hostUser.id,
    identity: hostIdentity,
    displayName,
    isHost: true,
    canPublishAudio: true,
    canPublishVideo: true,
    canScreenShare: true,
  });

  const session = await createRoomSession({
    roomId: room.id,
    participantId: participant.id,
    identity: hostIdentity,
    isHost: true,
    ttlHours: env.rooms.maxDurationHours,
  });

  await logRoomEvent({
    roomId: room.id,
    eventType: 'room_created',
    actorIdentity: hostIdentity,
    metadata: {
      isPublic: Boolean(isPublic),
      hasPassword: Boolean(passwordHash),
      waitingRoomEnabled: Boolean(waitingRoomEnabled),
      maxParticipants: effectiveMax,
    },
  });

  const livekitSync = await ensureLiveKitRoom({
    roomName: roomCode,
    maxParticipants: effectiveMax,
  });

  const livekitAuth = await createLiveKitParticipantToken({
    roomName: roomCode,
    identity: hostIdentity,
    displayName,
    isHost: true,
    canPublishAudio: true,
    canPublishVideo: true,
    canScreenShare: true,
  });

  return {
    room: sanitizeRoom(room),
    inviteUrl: buildInviteUrl(roomCode),
    participant: sanitizeParticipant(participant),
    sessionToken: session.rawToken,
    sessionExpiresAt: session.expiresAt,
    livekit: {
      ...livekitAuth,
      roomSynced: livekitSync.synced,
      preferredVideoCodec: env.livekit.preferredVideoCodec,
      iceServers: env.livekit.iceServers,
    },
  };
}

export async function getPublicRoomInfo(rawCode) {
  const roomCode = normalizeRoomCode(rawCode);
  const room = await findRoomByCode(roomCode);
  if (!room) throw httpError(404, 'Room not found. Check your room code or invite link.');

  const activeCount = await countActiveParticipantsInRoom(room.id);
  return {
    ...sanitizeRoom(room),
    activeParticipants: activeCount,
    isFull: activeCount >= room.max_participants,
    inviteUrl: buildInviteUrl(room.room_code),
    captchaRequired: env.captcha.enabled,
  };
}

async function admitParticipantIntoRoom(room, { displayName, identity = null }) {
  const activeCount = await countActiveParticipantsInRoom(room.id);
  if (activeCount >= room.max_participants) {
    throw httpError(409, `This room has reached its maximum capacity (${room.max_participants} participants).`);
  }

  const user = await createUser({ displayName });
  const participantIdentity = identity || generateParticipantIdentity(displayName, false);

  const canAudio = Boolean(room.default_can_publish_audio);
  const canVideo = Boolean(room.default_can_publish_video);
  const canShare = Boolean(room.default_can_screen_share);

  const participant = await createParticipant({
    roomId: room.id,
    userId: user.id,
    identity: participantIdentity,
    displayName,
    isHost: false,
    canPublishAudio: canAudio,
    canPublishVideo: canVideo,
    canScreenShare: canShare,
  });

  const session = await createRoomSession({
    roomId: room.id,
    participantId: participant.id,
    identity: participantIdentity,
    isHost: false,
    ttlHours: env.rooms.maxDurationHours,
  });

  await touchRoomActivity(room.id);
  await logRoomEvent({
    roomId: room.id,
    eventType: 'participant_joined',
    actorIdentity: participantIdentity,
    metadata: { displayName },
  });

  const livekitAuth = await createLiveKitParticipantToken({
    roomName: room.room_code,
    identity: participantIdentity,
    displayName,
    isHost: false,
    canPublishAudio: canAudio,
    canPublishVideo: canVideo,
    canScreenShare: canShare,
  });

  return {
    status: 'admitted',
    room: sanitizeRoom(room),
    inviteUrl: buildInviteUrl(room.room_code),
    participant: sanitizeParticipant(participant),
    sessionToken: session.rawToken,
    sessionExpiresAt: session.expiresAt,
    livekit: {
      ...livekitAuth,
      preferredVideoCodec: env.livekit.preferredVideoCodec,
      iceServers: env.livekit.iceServers,
    },
  };
}

export async function joinExistingRoom({ rawCode, displayName, password, io }) {
  const roomCode = normalizeRoomCode(rawCode);
  const room = await findRoomByCode(roomCode);
  if (!room) throw httpError(404, 'Room not found. Please verify the room code.');
  if (room.status !== 'active') throw httpError(410, 'This room has ended and is no longer accepting participants.');

  if (room.password_hash) {
    if (!password) {
      throw httpError(401, 'This room is password protected. Please enter the room password.');
    }
    const ok = await bcrypt.compare(password, room.password_hash);
    if (!ok) {
      throw httpError(401, 'Incorrect room password.');
    }
  }

  if (room.is_locked) {
    throw httpError(423, 'This room is currently locked by the host.');
  }

  const activeCount = await countActiveParticipantsInRoom(room.id);
  if (activeCount >= room.max_participants) {
    throw httpError(409, `This room has reached its maximum capacity (${room.max_participants} participants).`);
  }

  if (room.waiting_room_enabled) {
    const identity = generateParticipantIdentity(displayName, false);
    const request = await createWaitingRoomRequest({
      roomId: room.id,
      identity,
      displayName,
    });

    await logRoomEvent({
      roomId: room.id,
      eventType: 'waiting_room_requested',
      actorIdentity: identity,
      metadata: { displayName },
    });

    if (io) {
      io.to(`host:${room.room_code}`).emit('waiting-room:new', {
        id: request.id,
        identity: request.identity,
        displayName: request.displayName,
        createdAt: request.createdAt,
      });
    }

    return {
      status: 'waiting',
      room: sanitizeRoom(room),
      waitingRequest: {
        id: request.id,
        identity: request.identity,
        displayName: request.displayName,
        pollToken: request.pollToken,
        status: 'pending',
        createdAt: request.createdAt,
      },
    };
  }

  return admitParticipantIntoRoom(room, { displayName });
}

export async function claimWaitingRoomStatus({ rawCode, requestId, pollToken }) {
  const roomCode = normalizeRoomCode(rawCode);
  const room = await findRoomByCode(roomCode);
  if (!room) throw httpError(404, 'Room not found.');

  const request = await findWaitingRequestById(requestId);
  if (!request || request.room_id !== room.id) {
    throw httpError(404, 'Waiting room request not found.');
  }

  const validToken = await verifyWaitingPollToken(request, pollToken);
  if (!validToken) {
    throw httpError(403, 'Invalid waiting room verification token.');
  }

  if (room.status !== 'active') {
    return { status: 'room_ended' };
  }
  if (request.status === 'pending') {
    return { status: 'waiting' };
  }
  if (request.status === 'denied') {
    return { status: 'denied' };
  }
  if (request.status === 'consumed') {
    return { status: 'consumed' };
  }
  if (request.status === 'approved') {
    const claimed = await markWaitingRequestConsumed(request.id, room.id);
    if (!claimed || claimed.changes !== 1) {
      return { status: 'consumed' };
    }
    return admitParticipantIntoRoom(room, {
      displayName: request.display_name,
      identity: request.identity,
    });
  }
  return { status: request.status };
}

export async function refreshParticipantLiveKitToken(session) {
  const room = await findRoomByCode(session.room_code);
  if (!room || room.status !== 'active') {
    throw httpError(410, 'Room has ended.');
  }

  const participant = await findActiveParticipantByIdentity(room.id, session.identity);
  if (!participant) {
    throw httpError(403, 'You are no longer an active participant in this room.');
  }

  const livekitAuth = await createLiveKitParticipantToken({
    roomName: room.room_code,
    identity: participant.identity,
    displayName: participant.display_name,
    isHost: Boolean(participant.is_host),
    canPublishAudio: Boolean(participant.can_publish_audio),
    canPublishVideo: Boolean(participant.can_publish_video),
    canScreenShare: Boolean(participant.can_screen_share),
  });

  return {
    livekit: {
      ...livekitAuth,
      preferredVideoCodec: env.livekit.preferredVideoCodec,
      iceServers: env.livekit.iceServers,
    },
    participant: sanitizeParticipant(participant),
    room: sanitizeRoom(room),
  };
}

export async function leaveRoomBySession(session, io) {
  const room = await findRoomByCode(session.room_code);
  if (!room) return;

  await markParticipantLeft(room.id, session.identity, 'left');
  await revokeRoomSessionByParticipant(room.id, session.identity);
  await touchRoomActivity(room.id);

  await logRoomEvent({
    roomId: room.id,
    eventType: 'participant_left',
    actorIdentity: session.identity,
  });

  if (io) {
    io.to(`room:${room.room_code}`).emit('participants:updated', {
      participants: await listActiveParticipants(room.id),
    });
  }
}

export async function kickParticipant({ room, actorIdentity, targetIdentity, io }) {
  if (targetIdentity === room.host_identity) {
    throw httpError(400, 'The room host cannot be removed.');
  }

  await markParticipantLeft(room.id, targetIdentity, 'removed');
  await revokeRoomSessionByParticipant(room.id, targetIdentity);
  await touchRoomActivity(room.id);

  const livekitRes = await removeLiveKitParticipant({
    roomName: room.room_code,
    identity: targetIdentity,
  });

  await logRoomEvent({
    roomId: room.id,
    eventType: 'participant_removed',
    actorIdentity,
    metadata: { targetIdentity, livekitSynced: livekitRes.synced },
  });

  if (io) {
    io.to(`room:${room.room_code}`).emit('moderation:kicked', { targetIdentity });
    io.to(`room:${room.room_code}`).emit('participants:updated', {
      participants: await listActiveParticipants(room.id),
    });
  }

  return { ok: true, livekitSynced: livekitRes.synced };
}

export async function muteParticipant({ room, actorIdentity, targetIdentity, muted = true, io }) {
  const target = await findActiveParticipantByIdentity(room.id, targetIdentity);
  if (!target) throw httpError(404, 'Participant is not active in this room.');

  const livekitRes = await muteLiveKitParticipantAudio({
    roomName: room.room_code,
    identity: targetIdentity,
    muted,
  });

  await logRoomEvent({
    roomId: room.id,
    eventType: muted ? 'participant_muted' : 'participant_unmuted',
    actorIdentity,
    metadata: { targetIdentity, livekitSynced: livekitRes.synced },
  });

  if (io) {
    io.to(`room:${room.room_code}`).emit('moderation:mute-request', {
      targetIdentity,
      muted,
      enforcedBySfu: livekitRes.synced,
    });
  }

  return { ok: true, muted, livekitSynced: livekitRes.synced };
}

export async function changeParticipantPermissions({
  room,
  actorIdentity,
  targetIdentity,
  permissions,
  io,
}) {
  const target = await findActiveParticipantByIdentity(room.id, targetIdentity);
  if (!target) throw httpError(404, 'Participant is not active in this room.');

  const updated = await updateParticipantPermissions(room.id, targetIdentity, permissions);
  const sanitized = sanitizeParticipant(updated);

  const livekitRes = await updateLiveKitParticipantPermissions({
    roomName: room.room_code,
    identity: targetIdentity,
    canPublishAudio: sanitized.canPublishAudio,
    canPublishVideo: sanitized.canPublishVideo,
    canScreenShare: sanitized.canScreenShare,
  });

  await logRoomEvent({
    roomId: room.id,
    eventType: 'permissions_updated',
    actorIdentity,
    metadata: {
      targetIdentity,
      canPublishAudio: sanitized.canPublishAudio,
      canPublishVideo: sanitized.canPublishVideo,
      canScreenShare: sanitized.canScreenShare,
      livekitSynced: livekitRes.synced,
    },
  });

  if (io) {
    io.to(`room:${room.room_code}`).emit('moderation:permissions-updated', {
      targetIdentity,
      participant: sanitized,
    });
    io.to(`room:${room.room_code}`).emit('participants:updated', {
      participants: await listActiveParticipants(room.id),
    });
  }

  return { participant: sanitized, livekitSynced: livekitRes.synced };
}

export async function updateHostRoomSettings({ room, actorIdentity, settings, io }) {
  const patch = {};
  if (typeof settings.isLocked === 'boolean') patch.is_locked = settings.isLocked ? 1 : 0;
  if (typeof settings.waitingRoomEnabled === 'boolean') {
    patch.waiting_room_enabled = settings.waitingRoomEnabled ? 1 : 0;
  }
  if (typeof settings.defaultCanPublishAudio === 'boolean') {
    patch.default_can_publish_audio = settings.defaultCanPublishAudio ? 1 : 0;
  }
  if (typeof settings.defaultCanPublishVideo === 'boolean') {
    patch.default_can_publish_video = settings.defaultCanPublishVideo ? 1 : 0;
  }
  if (typeof settings.defaultCanScreenShare === 'boolean') {
    patch.default_can_screen_share = settings.defaultCanScreenShare ? 1 : 0;
  }
  if (typeof settings.maxParticipants === 'number') {
    patch.max_participants = clampMaxParticipants(settings.maxParticipants);
  }
  patch.last_activity_at = new Date().toISOString();

  const updated = await updateRoom(room.id, patch);
  const sanitized = sanitizeRoom(updated);

  await logRoomEvent({
    roomId: room.id,
    eventType: 'room_settings_updated',
    actorIdentity,
    metadata: settings,
  });

  if (io) {
    io.to(`room:${room.room_code}`).emit('room:updated', { room: sanitized });
  }

  return sanitized;
}

export async function decideWaitingRequest({ room, actorIdentity, requestId, decision, io }) {
  const request = await findWaitingRequestById(requestId);
  if (!request || request.room_id !== room.id) {
    throw httpError(404, 'Waiting room request not found.');
  }
  if (request.status !== 'pending') {
    throw httpError(409, 'This waiting room request has already been resolved.');
  }

  const nextStatus = decision === 'approve' ? 'approved' : 'denied';
  await resolveWaitingRequest(requestId, room.id, nextStatus);

  await logRoomEvent({
    roomId: room.id,
    eventType: nextStatus === 'approved' ? 'waiting_room_approved' : 'waiting_room_denied',
    actorIdentity,
    metadata: { targetIdentity: request.identity, displayName: request.display_name },
  });

  const pending = await listPendingWaitingRequests(room.id);
  if (io) {
    io.to(`host:${room.room_code}`).emit('waiting-room:updated', { requests: pending });
    io.to(`wait:${requestId}`).emit('waiting-room:decision', {
      requestId,
      decision: nextStatus,
    });
  }

  return { ok: true, status: nextStatus, pending };
}

export async function terminateRoom({ room, actorIdentity = 'system', reason = 'ended_by_host', io }) {
  if (room.status === 'ended') {
    return { ok: true, alreadyEnded: true, room: sanitizeRoom(room) };
  }

  const ended = await endRoomById(room.id);
  await closeAllParticipantsInRoom(room.id);
  await revokeAllSessionsForRoom(room.id);
  const livekitRes = await deleteLiveKitRoom({ roomName: room.room_code });

  await logRoomEvent({
    roomId: room.id,
    eventType: reason === 'auto_cleanup' ? 'room_auto_cleaned' : 'room_ended',
    actorIdentity,
    metadata: { reason, livekitSynced: livekitRes.synced },
  });

  if (io) {
    io.to(`room:${room.room_code}`).emit('room:ended', {
      roomCode: room.room_code,
      reason,
    });
  }

  return {
    ok: true,
    room: sanitizeRoom(ended),
    livekitSynced: livekitRes.synced,
  };
}
