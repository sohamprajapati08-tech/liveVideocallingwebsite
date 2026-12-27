import os from 'node:os';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';
import { getDb } from '../database/index.js';
import {
  countAdmins,
  createAdmin,
  createAdminSession,
  findAdminByUsername,
  updateAdminLastLogin,
} from '../models/adminModel.js';
import { countRooms, listRooms } from '../models/roomModel.js';
import {
  countTotalActiveParticipants,
  countTotalParticipantJoins,
  listAllActiveParticipants,
} from '../models/participantModel.js';
import { countOpenAbuseReports, listAbuseReports } from '../models/abuseReportModel.js';
import { getDailyRoomStats, listRecentEvents } from '../models/roomEventModel.js';
import { countUsers } from '../models/userModel.js';
import { probeLiveKitHealth } from './livekitService.js';
import { httpError } from '../middleware/errorHandler.js';

export async function ensureBootstrapAdmin() {
  const existingCount = await countAdmins();
  if (existingCount > 0) return false;

  const { username, password } = env.admin;
  if (!username || !password || password.startsWith('replace-with-') || password.length < 10) {
    console.warn(
      '[admin] No admin account exists yet. Set ADMIN_USERNAME and a strong ADMIN_PASSWORD (>=10 chars) in .env and restart or run `npm run db:seed-admin`.'
    );
    return false;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await createAdmin({ username, passwordHash, role: 'admin' });
  console.log(`[admin] Bootstrapped initial admin user "${username}".`);
  return true;
}

export async function authenticateAdmin({ username, password, ipAddress, userAgent }) {
  const admin = await findAdminByUsername(username);
  if (!admin) {
    throw httpError(401, 'Invalid admin username or password.');
  }

  const valid = await bcrypt.compare(password, admin.password_hash);
  if (!valid) {
    throw httpError(401, 'Invalid admin username or password.');
  }

  await updateAdminLastLogin(admin.id);
  const session = await createAdminSession({
    adminId: admin.id,
    ipAddress,
    userAgent,
    ttlHours: env.admin.sessionTtlHours,
  });

  return {
    admin: {
      id: admin.id,
      username: admin.username,
      role: admin.role,
    },
    sessionToken: session.rawToken,
    expiresAt: session.expiresAt,
  };
}

export async function getServerHealthDetails() {
  const db = getDb();
  let dbHealthy = false;
  let dbLatencyMs = null;
  const dbStart = Date.now();
  try {
    await db.ping();
    dbHealthy = true;
    dbLatencyMs = Date.now() - dbStart;
  } catch {
    dbHealthy = false;
  }

  const livekit = await probeLiveKitHealth();
  const mem = process.memoryUsage();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();

  return {
    status: dbHealthy ? 'ok' : 'degraded',
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    platform: `${os.platform()} ${os.release()}`,
    cpuCount: os.cpus().length,
    loadAverage: os.loadavg(),
    memory: {
      rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
      systemUsedPercent: Math.round(((totalMem - freeMem) / totalMem) * 100),
    },
    database: {
      client: db.client,
      healthy: dbHealthy,
      latencyMs: dbLatencyMs,
    },
    livekit,
    security: {
      httpsRequired: env.requireHttps,
      captchaEnabled: env.captcha.enabled,
      captchaProvider: env.captcha.provider,
      tokenTtlSeconds: env.livekit.tokenTtlSeconds,
      absoluteMaxParticipants: env.rooms.absoluteMaxParticipants,
    },
    timestamp: new Date().toISOString(),
  };
}

export async function getAdminOverview() {
  const [roomsCount, activeParticipants, totalJoins, totalUsers, openReports, dailyStats, recentEvents, health] =
    await Promise.all([
      countRooms(),
      countTotalActiveParticipants(),
      countTotalParticipantJoins(),
      countUsers(),
      countOpenAbuseReports(),
      getDailyRoomStats(7),
      listRecentEvents(25),
      getServerHealthDetails(),
    ]);

  return {
    metrics: {
      totalRooms: roomsCount.total,
      activeRooms: roomsCount.active,
      activeParticipants,
      totalParticipantJoins: totalJoins,
      totalGuestProfiles: totalUsers,
      openAbuseReports: openReports,
    },
    dailyStats,
    recentEvents,
    health,
  };
}

export async function getAdminDashboardData() {
  const [overview, rooms, activeParticipants, abuseReports] = await Promise.all([
    getAdminOverview(),
    listRooms({ limit: 100 }),
    listAllActiveParticipants({ limit: 100 }),
    listAbuseReports({ limit: 100 }),
  ]);

  return {
    ...overview,
    rooms,
    activeParticipants,
    abuseReports,
  };
}
