import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let dbAdapter = null;

function convertPlaceholdersForPg(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function normalizeRow(row) {
  if (!row) return null;
  const copy = {};
  for (const [key, value] of Object.entries(row)) {
    copy[key] = value instanceof Date ? value.toISOString() : value;
  }
  return copy;
}

class SqliteAdapter {
  constructor(filePath) {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.client = 'sqlite';
    this.filePath = filePath;
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  async migrate() {
    const schemaPath = path.join(__dirname, 'schema.sqlite.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    this.db.exec(schemaSql);
  }

  async run(sql, params = []) {
    const stmt = this.db.prepare(sql);
    const result = stmt.run(...params);
    return { changes: Number(result.changes ?? 0) };
  }

  async get(sql, params = []) {
    const stmt = this.db.prepare(sql);
    const row = stmt.get(...params);
    return normalizeRow(row);
  }

  async all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    const rows = stmt.all(...params);
    return rows.map(normalizeRow);
  }

  async ping() {
    this.db.prepare('SELECT 1 AS ok').get();
    return true;
  }

  async close() {
    this.db.close();
  }
}

class PostgresAdapter {
  constructor(config) {
    this.client = 'postgres';
    this.pool = new pg.Pool({
      connectionString: config.databaseUrl,
      max: config.pgPoolMax,
      ssl: config.pgSsl ? { rejectUnauthorized: false } : false,
    });
  }

  async migrate() {
    const schemaPath = path.join(__dirname, 'schema.postgres.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await this.pool.query(schemaSql);
  }

  async run(sql, params = []) {
    const res = await this.pool.query(convertPlaceholdersForPg(sql), params);
    return { changes: res.rowCount ?? 0 };
  }

  async get(sql, params = []) {
    const res = await this.pool.query(convertPlaceholdersForPg(sql), params);
    return normalizeRow(res.rows[0] || null);
  }

  async all(sql, params = []) {
    const res = await this.pool.query(convertPlaceholdersForPg(sql), params);
    return res.rows.map(normalizeRow);
  }

  async ping() {
    await this.pool.query('SELECT 1 AS ok');
    return true;
  }

  async close() {
    await this.pool.end();
  }
}

export async function initDatabase(overrideConfig = null) {
  if (dbAdapter) return dbAdapter;

  const client = overrideConfig?.client || env.db.client;
  if (client === 'postgres') {
    dbAdapter = new PostgresAdapter({
      databaseUrl: overrideConfig?.databaseUrl || env.db.databaseUrl,
      pgPoolMax: overrideConfig?.pgPoolMax || env.db.pgPoolMax,
      pgSsl: overrideConfig?.pgSsl ?? env.db.pgSsl,
    });
  } else {
    const sqlitePath = overrideConfig?.sqlitePath || env.db.sqlitePath;
    dbAdapter = new SqliteAdapter(sqlitePath);
  }

  await dbAdapter.migrate();
  return dbAdapter;
}

export function getDb() {
  if (!dbAdapter) {
    throw new Error('Database has not been initialized. Call initDatabase() first.');
  }
  return dbAdapter;
}

export async function closeDatabase() {
  if (dbAdapter) {
    await dbAdapter.close();
    dbAdapter = null;
  }
}
