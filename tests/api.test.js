import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import { createApp } from '../backend/app.js';
import { closeDatabase, initDatabase } from '../database/index.js';
import { createAdmin } from '../models/adminModel.js';
import { updateRoom } from '../models/roomModel.js';
import { runRoomCleanupPass } from '../services/cleanupService.js';
import { createBuiltinCaptchaChallenge, verifyCaptchaIfEnabled } from '../services/captchaService.js';

async function withTestServer(fn) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sp-connect-test-'));
  const dbPath = path.join(tempDir, 'test.sqlite');
  let server;

  try {
    await initDatabase({ client: 'sqlite', sqlitePath: dbPath });
    server = http.createServer(createApp());
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    await fn(baseUrl);
  } finally {
    if (server) {
      server.close();
      await once(server, 'close');
    }
    await closeDatabase();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

test('guest room lifecycle validates input, creates a room, and authorizes room state', async () => {
  await withTestServer(async (baseUrl) => {
    const invalid = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'x' }),
    });
    assert.equal(invalid.status, 400);

    const createdRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Room Host', maxParticipants: 2 }),
    });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();
    assert.match(created.room.roomCode, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    assert.ok(created.sessionToken);
    assert.equal(created.room.hasPassword, false);

    const unauthState = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/state`);
    assert.equal(unauthState.status, 401);

    const stateRes = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/state`, {
      headers: { 'x-room-session': created.sessionToken },
    });
    assert.equal(stateRes.status, 200);
    const state = await stateRes.json();
    assert.equal(state.participant.isHost, true);
    assert.equal(state.participants.length, 1);

    // Public metadata check
    const infoRes = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.activeParticipants, 1);
    assert.equal(info.isFull, false);

    // Second participant joins -> room is now full (maxParticipants: 2)
    const joinRes = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Room Guest' }),
    });
    assert.equal(joinRes.status, 200);
    const joined = await joinRes.json();
    assert.equal(joined.status, 'admitted');
    assert.notEqual(joined.participant.identity, created.participant.identity);

    // Third participant rejected by enforced capacity
    const fullRes = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Overflow Guest' }),
    });
    assert.equal(fullRes.status, 409);

    // Guest cannot call host-only moderation endpoints
    const guestLock = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/settings`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        'x-room-session': joined.sessionToken,
      },
      body: JSON.stringify({ isLocked: true }),
    });
    assert.equal(guestLock.status, 403);

    // Host updates guest permissions & verifies state
    const permRes = await fetch(
      `${baseUrl}/api/rooms/${created.room.roomCode}/participants/${joined.participant.identity}/permissions`,
      {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          'x-room-session': created.sessionToken,
        },
        body: JSON.stringify({ canScreenShare: false, canPublishVideo: false }),
      }
    );
    assert.equal(permRes.status, 200);
    const permData = await permRes.json();
    assert.equal(permData.participant.canScreenShare, false);
    assert.equal(permData.participant.canPublishVideo, false);

    // Host mutes and removes guest; guest session is revoked
    const muteRes = await fetch(
      `${baseUrl}/api/rooms/${created.room.roomCode}/participants/${joined.participant.identity}/mute`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
        body: JSON.stringify({ muted: true }),
      }
    );
    assert.equal(muteRes.status, 200);

    const removeRes = await fetch(
      `${baseUrl}/api/rooms/${created.room.roomCode}/participants/${joined.participant.identity}/remove`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
        body: JSON.stringify({}),
      }
    );
    assert.equal(removeRes.status, 200);

    const kickedState = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/state`, {
      headers: { 'x-room-session': joined.sessionToken },
    });
    assert.equal(kickedState.status, 401);

    // Host ends room; room becomes ended and rejects joins
    const endRes = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/end`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
      body: JSON.stringify({}),
    });
    assert.equal(endRes.status, 200);

    const joinEnded = await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Late Guest' }),
    });
    assert.equal(joinEnded.status, 410);
  });
});

test('password protection, room lock, and atomic waiting room approval work properly', async () => {
  await withTestServer(async (baseUrl) => {
    const createRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        displayName: 'Secure Host',
        password: 'strong-room-password',
        waitingRoomEnabled: true,
        isPublic: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const code = created.room.roomCode;
    assert.equal(created.room.hasPassword, true);
    assert.equal(created.room.waitingRoomEnabled, true);

    // Wrong password rejected
    const wrongPw = await fetch(`${baseUrl}/api/rooms/${code}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Visitor', password: 'wrong' }),
    });
    assert.equal(wrongPw.status, 401);

    // Right password enters waiting room (202)
    const waitRes = await fetch(`${baseUrl}/api/rooms/${code}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Visitor', password: 'strong-room-password' }),
    });
    assert.equal(waitRes.status, 202);
    const waitData = await waitRes.json();
    assert.equal(waitData.status, 'waiting');
    const reqId = waitData.waitingRequest.id;
    const pollToken = waitData.waitingRequest.pollToken;

    // Host sees pending request and approves it
    const pendingRes = await fetch(`${baseUrl}/api/rooms/${code}/waiting`, {
      headers: { 'x-room-session': created.sessionToken },
    });
    assert.equal(pendingRes.status, 200);
    const pendingData = await pendingRes.json();
    assert.equal(pendingData.requests.length, 1);

    const approveRes = await fetch(`${baseUrl}/api/rooms/${code}/waiting/${reqId}/approve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
      body: JSON.stringify({}),
    });
    assert.equal(approveRes.status, 200);

    // Parallel claim attempts: exactly ONE must admit, the other must see consumed
    const [claimA, claimB] = await Promise.all([
      fetch(`${baseUrl}/api/rooms/${code}/waiting/${reqId}/claim`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pollToken }),
      }).then((r) => r.json()),
      fetch(`${baseUrl}/api/rooms/${code}/waiting/${reqId}/claim`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pollToken }),
      }).then((r) => r.json()),
    ]);
    const statuses = [claimA.status, claimB.status].sort();
    assert.deepEqual(statuses, ['admitted', 'consumed']);

    // Host locks room; new joins rejected with 423
    const lockRes = await fetch(`${baseUrl}/api/rooms/${code}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
      body: JSON.stringify({ isLocked: true }),
    });
    assert.equal(lockRes.status, 200);

    const lockedJoin = await fetch(`${baseUrl}/api/rooms/${code}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Blocked Guest', password: 'strong-room-password' }),
    });
    assert.equal(lockedJoin.status, 423);
  });
});

test('abuse reporting, separate admin auth, room filtering, and cleanup work properly', async () => {
  await withTestServer(async (baseUrl) => {
    const pwHash = await bcrypt.hash('AdminTestPass!2026', 10);
    await createAdmin({ username: 'sysadmin', passwordHash: pwHash });

    // Create a room as guest
    const roomRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Host One', title: 'Alpha Sync' }),
    });
    const created = await roomRes.json();

    // Guest session MUST NOT access admin dashboard
    const denied = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { 'x-room-session': created.sessionToken },
    });
    assert.equal(denied.status, 401);

    // Submit abuse report
    const reportRes = await fetch(`${baseUrl}/api/abuse-reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
      body: JSON.stringify({
        roomCode: created.room.roomCode,
        reporterName: 'Host One',
        reason: 'spam',
        details: 'Repeated unwanted join attempts.',
      }),
    });
    assert.equal(reportRes.status, 201);
    const reportCreated = await reportRes.json();

    // Admin login sets HttpOnly cookie
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'sysadmin', password: 'AdminTestPass!2026' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie');
    assert.ok(setCookie && setCookie.includes('sp_admin_session='));
    assert.ok(/HttpOnly/i.test(setCookie));
    const cookieHeader = setCookie.split(';')[0];

    // Admin dashboard metrics + health
    const dashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { cookie: cookieHeader },
    });
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.metrics.totalRooms, 1);
    assert.equal(dash.metrics.activeRooms, 1);
    assert.equal(dash.metrics.openAbuseReports, 1);
    assert.equal(dash.health.database.healthy, true);

    // Admin room search
    const searchRes = await fetch(`${baseUrl}/api/admin/rooms?search=Alpha&status=active`, {
      headers: { cookie: cookieHeader },
    });
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.equal(searchData.rooms.length, 1);

    // Admin updates abuse report with note
    const patchReport = await fetch(`${baseUrl}/api/admin/reports/${reportCreated.reportId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: cookieHeader },
      body: JSON.stringify({ status: 'resolved', adminNote: 'Reviewed and closed.' }),
    });
    assert.equal(patchReport.status, 200);
    const updatedReport = await patchReport.json();
    assert.equal(updatedReport.report.status, 'resolved');
    assert.equal(updatedReport.report.adminNote, 'Reviewed and closed.');

    // Public health & stats endpoints return minimal safe payloads
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const statsRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(statsRes.status, 200);
    const stats = await statsRes.json();
    assert.equal(stats.activeRooms, 1);

    // Cleanup worker terminates stale empty rooms
    await fetch(`${baseUrl}/api/rooms/${created.room.roomCode}/leave`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-room-session': created.sessionToken },
      body: JSON.stringify({}),
    });
    const oldTimestamp = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await updateRoom(created.room.id, { last_activity_at: oldTimestamp });
    const cleaned = await runRoomCleanupPass(null);
    assert.equal(cleaned, 1);
  });
});

test('built-in HMAC captcha challenge verifies valid token format', async () => {
  const challenge = createBuiltinCaptchaChallenge();
  assert.match(challenge.question, /^What is \d+ \+ \d+\?$/);
  assert.ok(challenge.token.includes('.'));
  // Ensure verification helper succeeds cleanly when captcha feature flag is off
  const ok = await verifyCaptchaIfEnabled({});
  assert.equal(ok, true);
});
