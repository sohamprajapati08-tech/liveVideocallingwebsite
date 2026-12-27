-- SP CONNECT SQLite Schema
-- Required core tables: users, rooms, participants, room_events
-- Additional tables support secure sessions, waiting rooms, moderation, abuse reports, and admin auth.
-- NOTE: Camera and microphone recordings are NEVER permanently stored.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT 'SP CONNECT Room',
  host_identity TEXT NOT NULL,
  host_user_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  is_public INTEGER NOT NULL DEFAULT 1,
  is_locked INTEGER NOT NULL DEFAULT 0,
  waiting_room_enabled INTEGER NOT NULL DEFAULT 0,
  password_hash TEXT,
  max_participants INTEGER NOT NULL DEFAULT 16,
  default_can_publish_audio INTEGER NOT NULL DEFAULT 1,
  default_can_publish_video INTEGER NOT NULL DEFAULT 1,
  default_can_screen_share INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  ended_at TEXT,
  FOREIGN KEY (host_user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_rooms_code ON rooms (room_code);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms (status);
CREATE INDEX IF NOT EXISTS idx_rooms_created_at ON rooms (created_at);

CREATE TABLE IF NOT EXISTS participants (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  user_id TEXT,
  identity TEXT NOT NULL,
  display_name TEXT NOT NULL,
  is_host INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left', 'removed')),
  can_publish_audio INTEGER NOT NULL DEFAULT 1,
  can_publish_video INTEGER NOT NULL DEFAULT 1,
  can_screen_share INTEGER NOT NULL DEFAULT 1,
  joined_at TEXT NOT NULL,
  left_at TEXT,
  FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_participants_room_id ON participants (room_id);
CREATE INDEX IF NOT EXISTS idx_participants_room_active ON participants (room_id, left_at);
CREATE INDEX IF NOT EXISTS idx_participants_identity ON participants (room_id, identity);

CREATE TABLE IF NOT EXISTS room_events (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor_identity TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_room_events_room_id ON room_events (room_id);
CREATE INDEX IF NOT EXISTS idx_room_events_created_at ON room_events (created_at);

CREATE TABLE IF NOT EXISTS room_sessions (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  participant_id TEXT NOT NULL,
  identity TEXT NOT NULL,
  is_host INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE CASCADE,
  FOREIGN KEY (participant_id) REFERENCES participants (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_room_sessions_token_hash ON room_sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_room_sessions_room ON room_sessions (room_id);

CREATE TABLE IF NOT EXISTS waiting_room_requests (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  identity TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'consumed')),
  poll_token_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_waiting_room_room_status ON waiting_room_requests (room_id, status);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  room_id TEXT,
  room_code TEXT NOT NULL,
  reporter_name TEXT NOT NULL,
  reporter_identity TEXT,
  reported_identity TEXT,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  admin_note TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_abuse_reports_status ON abuse_reports (status);
CREATE INDEX IF NOT EXISTS idx_abuse_reports_created_at ON abuse_reports (created_at);

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_token_hash ON admin_sessions (token_hash);
