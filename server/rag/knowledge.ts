import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, newId, nowUtc } from '../database/db.ts';
import type { KnowledgeDocument } from '../../shared/types.ts';

const DOCS_DIR = path.resolve(process.cwd(), 'data', 'documents');
if (!fs.existsSync(DOCS_DIR)) {
  fs.mkdirSync(DOCS_DIR, { recursive: true });
}

const ALLOWED_EXTENSIONS = new Set(['.txt', '.md', '.json', '.csv']);
const MAX_DOC_BYTES = 512 * 1024; // 512 KB limit for local POC

function tokenize(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length > 2),
    ),
  );
}

export function uploadKnowledgeDocument(params: {
  venueId: string;
  title: string;
  docType: KnowledgeDocument['docType'];
  filename: string;
  content: string;
  uploadedBy: string;
}): KnowledgeDocument {
  const safeBase = path.basename(params.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(safeBase).toLowerCase() || '.txt';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported file extension ${ext}. Allowed: .txt, .md, .json, .csv`);
  }
  const bytes = Buffer.byteLength(params.content, 'utf8');
  if (bytes > MAX_DOC_BYTES) {
    throw new Error(`Document exceeds maximum size (${MAX_DOC_BYTES} bytes)`);
  }

  const contentHash = crypto.createHash('sha256').update(params.content).digest('hex');
  const duplicate = db
    .prepare(`SELECT id, venue_id, title, doc_type, filename, content, chunk_count, uploaded_at, uploaded_by FROM knowledge_documents WHERE venue_id = ? AND content_hash = ?`)
    .get(params.venueId, contentHash) as Record<string, unknown> | undefined;

  if (duplicate) {
    return {
      id: String(duplicate.id),
      venueId: String(duplicate.venue_id),
      title: String(duplicate.title),
      docType: duplicate.doc_type as KnowledgeDocument['docType'],
      filename: String(duplicate.filename),
      content: String(duplicate.content),
      chunkCount: Number(duplicate.chunk_count),
      uploadedAt: String(duplicate.uploaded_at),
      uploadedBy: String(duplicate.uploaded_by),
    };
  }

  const id = newId('kdoc');
  const resolved = path.resolve(DOCS_DIR, `${id}_${safeBase}`);
  if (!resolved.startsWith(DOCS_DIR + path.sep)) {
    throw new Error('Invalid document path');
  }
  fs.writeFileSync(resolved, params.content, 'utf8');

  const chunks = params.content.match(/.{1,380}(\s|$)/gs) ?? [params.content];
  const now = nowUtc();

  db.prepare(`
    INSERT INTO knowledge_documents (id, venue_id, title, doc_type, filename, content, content_hash, chunk_count, uploaded_at, uploaded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, params.venueId, params.title, params.docType, safeBase, params.content, contentHash, chunks.length, now, params.uploadedBy);

  chunks.forEach((chunk, idx) => {
    const tokens = tokenize(chunk);
    db.prepare(`
      INSERT INTO knowledge_chunks (id, document_id, venue_id, chunk_index, text, tokens_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(`${id}_c${idx}`, id, params.venueId, idx, chunk.trim(), JSON.stringify(tokens));
  });

  return {
    id,
    venueId: params.venueId,
    title: params.title,
    docType: params.docType,
    filename: safeBase,
    content: params.content,
    chunkCount: chunks.length,
    uploadedAt: now,
    uploadedBy: params.uploadedBy,
  };
}

export function listKnowledgeDocuments(venueId?: string): KnowledgeDocument[] {
  const rows = venueId
    ? (db.prepare(`SELECT * FROM knowledge_documents WHERE venue_id = ? ORDER BY uploaded_at DESC`).all(venueId) as Array<Record<string, unknown>>)
    : (db.prepare(`SELECT * FROM knowledge_documents ORDER BY uploaded_at DESC`).all() as Array<Record<string, unknown>>);

  return rows.map((r) => ({
    id: String(r.id),
    venueId: String(r.venue_id),
    title: String(r.title),
    docType: r.doc_type as KnowledgeDocument['docType'],
    filename: String(r.filename),
    content: String(r.content),
    chunkCount: Number(r.chunk_count),
    uploadedAt: String(r.uploaded_at),
    uploadedBy: String(r.uploaded_by),
  }));
}

export function deleteKnowledgeDocument(docId: string): boolean {
  const res = db.prepare(`DELETE FROM knowledge_documents WHERE id = ?`).run(docId);
  return res.changes > 0;
}

export function searchKnowledge(query: string, venueId?: string, topK = 4): Array<{
  documentId: string;
  title: string;
  venueId: string;
  docType: string;
  excerpt: string;
  score: number;
}> {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return [];

  const sql = venueId
    ? `SELECT c.text, c.tokens_json, d.id as doc_id, d.title, d.venue_id, d.doc_type
       FROM knowledge_chunks c JOIN knowledge_documents d ON c.document_id = d.id
       WHERE c.venue_id = ?`
    : `SELECT c.text, c.tokens_json, d.id as doc_id, d.title, d.venue_id, d.doc_type
       FROM knowledge_chunks c JOIN knowledge_documents d ON c.document_id = d.id`;

  const rows = (venueId ? db.prepare(sql).all(venueId) : db.prepare(sql).all()) as Array<Record<string, unknown>>;

  const scored = rows
    .map((r) => {
      const tokens = new Set<string>(JSON.parse(String(r.tokens_json)));
      let overlap = 0;
      for (const qt of qTokens) {
        if (tokens.has(qt)) overlap += 1;
        else {
          for (const dt of tokens) {
            if (dt.includes(qt) || qt.includes(dt)) {
              overlap += 0.5;
              break;
            }
          }
        }
      }
      const score = overlap / Math.sqrt(Math.max(tokens.size, 1));
      return {
        documentId: String(r.doc_id),
        title: String(r.title),
        venueId: String(r.venue_id),
        docType: String(r.doc_type),
        excerpt: String(r.text),
        score: Math.round(score * 1000) / 1000,
      };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return scored;
}
