import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AuditEvent } from '../../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = path.join(DATA_DIR, 'app.db');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    first_name TEXT NOT NULL,
    role TEXT NOT NULL,
    organization TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    venue_id TEXT,
    verified INTEGER NOT NULL DEFAULT 1,
    sms_opt_in INTEGER NOT NULL DEFAULT 1,
    password_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS objects (
    id TEXT PRIMARY KEY,
    object_type TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    venue_id TEXT,
    brief_id TEXT,
    order_id TEXT,
    status TEXT,
    data_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_objects_type ON objects(object_type);
  CREATE INDEX IF NOT EXISTS idx_objects_brief ON objects(brief_id);
  CREATE INDEX IF NOT EXISTS idx_objects_venue ON objects(venue_id);
  CREATE INDEX IF NOT EXISTS idx_objects_order ON objects(order_id);

  CREATE TABLE IF NOT EXISTS audit_events (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    object_type TEXT NOT NULL,
    object_id TEXT NOT NULL,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    before_json TEXT,
    after_json TEXT,
    rule_id TEXT NOT NULL,
    prompt_version TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_audit_obj ON audit_events(object_id);

  CREATE TABLE IF NOT EXISTS idempotency_keys (
    key TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL,
    response_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    brief_id TEXT,
    agent_side TEXT NOT NULL,
    venue_id TEXT,
    tenant_id TEXT NOT NULL,
    messages_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS knowledge_documents (
    id TEXT PRIMARY KEY,
    venue_id TEXT NOT NULL,
    title TEXT NOT NULL,
    doc_type TEXT NOT NULL,
    filename TEXT NOT NULL,
    content TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    chunk_count INTEGER NOT NULL,
    uploaded_at TEXT NOT NULL,
    uploaded_by TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS knowledge_chunks (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    venue_id TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    text TEXT NOT NULL,
    tokens_json TEXT NOT NULL,
    FOREIGN KEY(document_id) REFERENCES knowledge_documents(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS outbox_messages (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    recipient TEXT NOT NULL,
    recipient_verified INTEGER NOT NULL,
    subject TEXT,
    body TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feature_switches (
    key TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    negotiation_enabled INTEGER NOT NULL DEFAULT 1,
    signing_enabled INTEGER NOT NULL DEFAULT 1,
    payments_enabled INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    updated_by TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS forecast_actuals (
    id TEXT PRIMARY KEY,
    venue_id TEXT NOT NULL,
    event_date TEXT NOT NULL,
    daypart TEXT NOT NULL,
    forecast_rounds INTEGER NOT NULL,
    actual_rounds INTEGER NOT NULL,
    forecast_rate_cents INTEGER NOT NULL,
    actual_rate_cents INTEGER NOT NULL,
    forecast_ancillary_cents INTEGER NOT NULL,
    actual_ancillary_cents INTEGER NOT NULL,
    forecast_contribution_cents INTEGER NOT NULL,
    actual_contribution_cents INTEGER NOT NULL,
    variance_cents INTEGER NOT NULL,
    calibration_version TEXT NOT NULL,
    recorded_at TEXT NOT NULL
  );
`);

export function nowUtc(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function upsertObject<T extends { id: string; version?: number; tenantId?: string; createdAt?: string; updatedAt?: string }>(
  objectType: string,
  obj: T,
  meta?: { venueId?: string; briefId?: string; orderId?: string; status?: string },
): void {
  const now = nowUtc();
  const createdAt = obj.createdAt ?? now;
  const updatedAt = obj.updatedAt ?? now;
  const version = obj.version ?? 1;
  const tenantId = obj.tenantId ?? 'squeez_default';

  const stmt = db.prepare(`
    INSERT INTO objects (id, object_type, tenant_id, version, venue_id, brief_id, order_id, status, data_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      version = excluded.version,
      venue_id = COALESCE(excluded.venue_id, objects.venue_id),
      brief_id = COALESCE(excluded.brief_id, objects.brief_id),
      order_id = COALESCE(excluded.order_id, objects.order_id),
      status = COALESCE(excluded.status, objects.status),
      data_json = excluded.data_json,
      updated_at = excluded.updated_at
  `);
  stmt.run(
    obj.id,
    objectType,
    tenantId,
    version,
    meta?.venueId ?? null,
    meta?.briefId ?? null,
    meta?.orderId ?? null,
    meta?.status ?? null,
    JSON.stringify(obj),
    createdAt,
    updatedAt,
  );
}

export function getObject<T>(id: string): T | null {
  const row = db.prepare(`SELECT data_json FROM objects WHERE id = ?`).get(id) as { data_json: string } | undefined;
  return row ? (JSON.parse(row.data_json) as T) : null;
}

export function listObjects<T>(objectType: string, filter?: { briefId?: string; venueId?: string; orderId?: string; tenantId?: string }): T[] {
  let sql = `SELECT data_json FROM objects WHERE object_type = ?`;
  const params: Array<string> = [objectType];
  if (filter?.briefId) {
    sql += ` AND brief_id = ?`;
    params.push(filter.briefId);
  }
  if (filter?.venueId) {
    sql += ` AND venue_id = ?`;
    params.push(filter.venueId);
  }
  if (filter?.orderId) {
    sql += ` AND order_id = ?`;
    params.push(filter.orderId);
  }
  if (filter?.tenantId) {
    sql += ` AND tenant_id = ?`;
    params.push(filter.tenantId);
  }
  sql += ` ORDER BY updated_at DESC`;
  const rows = db.prepare(sql).all(...params) as Array<{ data_json: string }>;
  return rows.map((r) => JSON.parse(r.data_json) as T);
}

export function appendAudit(event: Omit<AuditEvent, 'id' | 'timestamp'>): AuditEvent {
  const record: AuditEvent = {
    id: newId('aud'),
    timestamp: nowUtc(),
    ...event,
  };
  db.prepare(`
    INSERT INTO audit_events (id, tenant_id, timestamp, object_type, object_id, action, actor, before_json, after_json, rule_id, prompt_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    record.id,
    record.tenantId,
    record.timestamp,
    record.objectType,
    record.objectId,
    record.action,
    record.actor,
    record.beforeJson,
    record.afterJson,
    record.ruleId,
    record.promptVersion ?? null,
  );
  return record;
}

export function listAuditEvents(objectId?: string, limit = 150): AuditEvent[] {
  const rows = objectId
    ? (db.prepare(`SELECT * FROM audit_events WHERE object_id = ? ORDER BY timestamp DESC LIMIT ?`).all(objectId, limit) as Array<Record<string, unknown>>)
    : (db.prepare(`SELECT * FROM audit_events ORDER BY timestamp DESC LIMIT ?`).all(limit) as Array<Record<string, unknown>>);

  return rows.map((r) => ({
    id: String(r.id),
    tenantId: String(r.tenant_id),
    timestamp: String(r.timestamp),
    objectType: String(r.object_type),
    objectId: String(r.object_id),
    action: String(r.action),
    actor: String(r.actor),
    beforeJson: r.before_json ? String(r.before_json) : null,
    afterJson: r.after_json ? String(r.after_json) : null,
    ruleId: String(r.rule_id),
    promptVersion: r.prompt_version ? String(r.prompt_version) : undefined,
  }));
}

export function checkIdempotency(key: string): unknown | null {
  const row = db.prepare(`SELECT response_json FROM idempotency_keys WHERE key = ?`).get(key) as { response_json: string } | undefined;
  return row ? JSON.parse(row.response_json) : null;
}

export function storeIdempotency(key: string, endpoint: string, response: unknown): void {
  db.prepare(`
    INSERT OR IGNORE INTO idempotency_keys (key, endpoint, response_json, created_at)
    VALUES (?, ?, ?, ?)
  `).run(key, endpoint, JSON.stringify(response), nowUtc());
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expected] = stored.split(':');
  if (!salt || !expected) return false;
  const actual = crypto.scryptSync(password, salt, 32).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(expected, 'hex'));
}
