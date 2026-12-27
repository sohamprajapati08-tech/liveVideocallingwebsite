import crypto from 'node:crypto';
import { getDb } from '../database/index.js';

function formatReport(row) {
  if (!row) return null;
  return {
    id: row.id,
    roomId: row.room_id,
    roomCode: row.room_code,
    reporterName: row.reporter_name,
    reporterIdentity: row.reporter_identity,
    reportedIdentity: row.reported_identity,
    reason: row.reason,
    details: row.details,
    status: row.status,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

export async function createAbuseReport({
  roomId = null,
  roomCode,
  reporterName,
  reporterIdentity = null,
  reportedIdentity = null,
  reason,
  details = null,
}) {
  const db = getDb();
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  await db.run(
    `INSERT INTO abuse_reports (
      id, room_id, room_code, reporter_name, reporter_identity,
      reported_identity, reason, details, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
    [id, roomId, roomCode, reporterName, reporterIdentity, reportedIdentity, reason, details, createdAt]
  );

  const row = await db.get('SELECT * FROM abuse_reports WHERE id = ?', [id]);
  return formatReport(row);
}

export async function listAbuseReports({ status = null, limit = 100 } = {}) {
  const db = getDb();
  const params = [];
  let where = '';
  if (status && ['open', 'reviewing', 'resolved', 'dismissed'].includes(status)) {
    where = 'WHERE status = ?';
    params.push(status);
  }
  params.push(limit);

  const rows = await db.all(
    `SELECT * FROM abuse_reports ${where} ORDER BY created_at DESC LIMIT ?`,
    params
  );
  return rows.map(formatReport);
}

export async function updateAbuseReport(id, { status, adminNote }) {
  const db = getDb();
  const resolvedAt = status === 'resolved' || status === 'dismissed' ? new Date().toISOString() : null;
  await db.run(
    'UPDATE abuse_reports SET status = ?, admin_note = ?, resolved_at = ? WHERE id = ?',
    [status, adminNote || null, resolvedAt, id]
  );
  const row = await db.get('SELECT * FROM abuse_reports WHERE id = ?', [id]);
  return formatReport(row);
}

export async function countOpenAbuseReports() {
  const db = getDb();
  const row = await db.get("SELECT COUNT(*) AS count FROM abuse_reports WHERE status IN ('open', 'reviewing')");
  return Number(row?.count ?? 0);
}
