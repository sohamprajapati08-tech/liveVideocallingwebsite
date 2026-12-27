import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
  WebhookReceiver,
} from 'livekit-server-sdk';
import { env, isLiveKitConfigured } from '../config/env.js';

let roomClient = null;
let webhookReceiver = null;

function getRoomServiceClient() {
  if (!isLiveKitConfigured()) return null;
  if (!roomClient) {
    roomClient = new RoomServiceClient(
      env.livekit.httpUrl,
      env.livekit.apiKey,
      env.livekit.apiSecret
    );
  }
  return roomClient;
}

function getWebhookReceiver() {
  if (!isLiveKitConfigured()) return null;
  if (!webhookReceiver) {
    webhookReceiver = new WebhookReceiver(env.livekit.apiKey, env.livekit.apiSecret);
  }
  return webhookReceiver;
}

function buildPublishSources({
  canPublishAudio = true,
  canPublishVideo = true,
  canScreenShare = true,
}) {
  const sources = [];
  if (canPublishAudio) sources.push(TrackSource.MICROPHONE);
  if (canPublishVideo) sources.push(TrackSource.CAMERA);
  if (canScreenShare) {
    sources.push(TrackSource.SCREEN_SHARE);
    sources.push(TrackSource.SCREEN_SHARE_AUDIO);
  }
  return sources;
}

export async function createLiveKitParticipantToken({
  roomName,
  identity,
  displayName,
  isHost = false,
  canPublishAudio = true,
  canPublishVideo = true,
  canScreenShare = true,
}) {
  if (!isLiveKitConfigured()) {
    return {
      configured: false,
      token: null,
      livekitUrl: env.livekit.url,
      expiresAt: null,
    };
  }

  const ttlSeconds = env.livekit.tokenTtlSeconds;
  const at = new AccessToken(env.livekit.apiKey, env.livekit.apiSecret, {
    identity,
    name: displayName,
    ttl: ttlSeconds,
    metadata: JSON.stringify({ isHost }),
  });

  const canPublishSources = buildPublishSources({
    canPublishAudio,
    canPublishVideo,
    canScreenShare,
  });

  at.addGrant({
    room: roomName,
    roomJoin: true,
    canSubscribe: true,
    canPublish: canPublishSources.length > 0,
    canPublishData: true,
    canPublishSources,
    roomAdmin: isHost,
  });

  const token = await at.toJwt();
  return {
    configured: true,
    token,
    livekitUrl: env.livekit.url,
    expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
  };
}

export async function ensureLiveKitRoom({ roomName, maxParticipants }) {
  const client = getRoomServiceClient();
  if (!client) return { synced: false, reason: 'LiveKit credentials not configured' };

  try {
    await client.createRoom({
      name: roomName,
      emptyTimeout: env.rooms.emptyTimeoutMinutes * 60,
      maxParticipants,
    });
    return { synced: true };
  } catch (err) {
    // If room already exists or SFU is temporarily offline, report honestly without blocking app state
    return { synced: false, reason: err.message || 'LiveKit SFU unreachable' };
  }
}

export async function removeLiveKitParticipant({ roomName, identity }) {
  const client = getRoomServiceClient();
  if (!client) return { synced: false, reason: 'LiveKit not configured' };
  try {
    await client.removeParticipant(roomName, identity);
    return { synced: true };
  } catch (err) {
    return { synced: false, reason: err.message };
  }
}

export async function muteLiveKitParticipantAudio({ roomName, identity, muted = true }) {
  const client = getRoomServiceClient();
  if (!client) return { synced: false, reason: 'LiveKit not configured' };

  try {
    const info = await client.getParticipant(roomName, identity);
    const audioTracks = (info.tracks || []).filter(
      (t) => t.source === TrackSource.MICROPHONE || t.type === 0 // TrackType.AUDIO === 0
    );
    if (audioTracks.length === 0) {
      return { synced: true, mutedTracks: 0 };
    }
    for (const track of audioTracks) {
      await client.mutePublishedTrack(roomName, identity, track.sid, muted);
    }
    return { synced: true, mutedTracks: audioTracks.length };
  } catch (err) {
    return { synced: false, reason: err.message };
  }
}

export async function updateLiveKitParticipantPermissions({
  roomName,
  identity,
  canPublishAudio,
  canPublishVideo,
  canScreenShare,
}) {
  const client = getRoomServiceClient();
  if (!client) return { synced: false, reason: 'LiveKit not configured' };

  try {
    const canPublishSources = buildPublishSources({
      canPublishAudio,
      canPublishVideo,
      canScreenShare,
    });
    await client.updateParticipant(roomName, identity, {
      permission: {
        canSubscribe: true,
        canPublish: canPublishSources.length > 0,
        canPublishData: true,
        canPublishSources,
      },
    });
    return { synced: true };
  } catch (err) {
    return { synced: false, reason: err.message };
  }
}

export async function deleteLiveKitRoom({ roomName }) {
  const client = getRoomServiceClient();
  if (!client) return { synced: false, reason: 'LiveKit not configured' };
  try {
    await client.deleteRoom(roomName);
    return { synced: true };
  } catch (err) {
    return { synced: false, reason: err.message };
  }
}

export async function probeLiveKitHealth() {
  if (!isLiveKitConfigured()) {
    return {
      configured: false,
      reachable: false,
      status: 'unconfigured',
      url: env.livekit.url,
      message: 'LIVEKIT_API_KEY / LIVEKIT_API_SECRET not set in .env.',
      activeRooms: 0,
    };
  }

  const startedAt = Date.now();
  try {
    const client = getRoomServiceClient();
    const rooms = await Promise.race([
      client.listRooms(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('LiveKit SFU health check timed out.')), 2500)
      ),
    ]);
    return {
      configured: true,
      reachable: true,
      status: 'healthy',
      url: env.livekit.url,
      latencyMs: Date.now() - startedAt,
      activeRooms: Array.isArray(rooms) ? rooms.length : 0,
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      status: 'unreachable',
      url: env.livekit.url,
      latencyMs: Date.now() - startedAt,
      message: err.message || 'Unable to reach LiveKit SFU server.',
      activeRooms: 0,
    };
  }
}

export async function verifyAndParseWebhook(rawBody, authHeader) {
  const receiver = getWebhookReceiver();
  if (!receiver) {
    throw new Error('LiveKit webhook receiver is not configured.');
  }
  return receiver.receive(rawBody, authHeader);
}
