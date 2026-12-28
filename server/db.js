import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DB_PATH } from './config.js';

if (DB_PATH !== ':memory:') fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL,
    pass_hash     TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    trial_ends    INTEGER NOT NULL DEFAULT 0,
    premium_until INTEGER NOT NULL DEFAULT 0,
    plan          TEXT,
    stripe_customer TEXT,
    stripe_sub    TEXT,
    sub_status    TEXT,
    cancel_at_period_end INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires    INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vouchers (
    code          TEXT PRIMARY KEY,
    months        INTEGER NOT NULL,
    created_at    INTEGER NOT NULL,
    buyer_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    stripe_session TEXT UNIQUE,
    redeemed_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    redeemed_at   INTEGER
  );

  CREATE TABLE IF NOT EXISTS payments (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind         TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    reference    TEXT,
    created_at   INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ai_usage (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day     TEXT NOT NULL,
    count   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
  );

  CREATE TABLE IF NOT EXISTS preset_choice (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    preset  TEXT NOT NULL,
    at      INTEGER NOT NULL
  );

  -- One-time links: password reset and address confirmation (only a hash is stored)
  CREATE TABLE IF NOT EXISTS user_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    expires    INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_sync (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    lineage    TEXT NOT NULL,
    rev        INTEGER NOT NULL,
    json       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shared_lists (
    id         TEXT PRIMARY KEY,
    owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    invite     TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    rev        INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS shared_members (
    list_id   TEXT NOT NULL REFERENCES shared_lists(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (list_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS shared_members_user ON shared_members(user_id);
  CREATE TABLE IF NOT EXISTS shared_items (
    list_id  TEXT NOT NULL REFERENCES shared_lists(id) ON DELETE CASCADE,
    key      TEXT NOT NULL,
    json     TEXT NOT NULL,
    added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    pos      INTEGER NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (list_id, key)
  );

  CREATE TABLE IF NOT EXISTS listening_rooms (
    id         TEXT PRIMARY KEY,
    code       TEXT NOT NULL UNIQUE,
    host_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    state      TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS listening_members (
    room_id   TEXT NOT NULL REFERENCES listening_rooms(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (room_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS listening_members_user ON listening_members(user_id);
  CREATE TABLE IF NOT EXISTS listening_messages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id    TEXT NOT NULL REFERENCES listening_rooms(id) ON DELETE CASCADE,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name       TEXT NOT NULL,
    text       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feedback (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    text       TEXT NOT NULL,
    info       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    done       INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS lyrics_cache (
    key        TEXT PRIMARY KEY,
    json       TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
  );
`);

// Additive migrations for existing databases.
const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
for (const [col, def] of [
  ['student_status', "TEXT NOT NULL DEFAULT 'none'"],
  ['student_type', 'TEXT'],
  ['student_school', 'TEXT'],
  ['student_valid_until', 'INTEGER NOT NULL DEFAULT 0'],
  ['student_requested_at', 'INTEGER'],
  ['email_verified', 'INTEGER NOT NULL DEFAULT 0'],
]) {
  if (!userCols.has(col)) db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`);
}

export const now = () => Date.now();

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
