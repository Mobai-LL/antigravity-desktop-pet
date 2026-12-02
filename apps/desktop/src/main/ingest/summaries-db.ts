import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import type { AgSource, ConversationMeta } from '@agpet/core';
import { applyWalToDbBuffer } from './sqlite-wal';

let sqlPromise: Promise<SqlJsStatic> | null = null;

interface DbFileCacheEntry {
  sig: string;
  rows: ConversationMeta[];
}

const dbCache = new Map<string, DbFileCacheEntry>();

function getDbFileSignature(dbPath: string): string | null {
  try {
    const dbStat = fs.statSync(dbPath);
    const walPath = `${dbPath}-wal`;
    let walSig = 'none';
    if (fs.existsSync(walPath)) {
      try {
        const walStat = fs.statSync(walPath);
        walSig = `${walStat.size}:${walStat.mtimeMs}`;
      } catch {
        walSig = 'err';
      }
    }
    return `${dbStat.size}:${dbStat.mtimeMs}|${walSig}`;
  } catch {
    return null;
  }
}

function resolveWasmFile(file: string): string {
  const candidates: string[] = [];
  try {
    const req = createRequire(import.meta.url);
    candidates.push(req.resolve(`sql.js/dist/${file}`));
  } catch {
    // ignore
  }
  candidates.push(
    path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
    path.join(process.resourcesPath ?? '', file)
  );
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return file;
}

async function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: (file) => resolveWasmFile(file)
    });
  }
  return sqlPromise;
}

function parseWorkspaceUri(raw: string): string | undefined {
  if (!raw) return undefined;
  try {
    const arr = JSON.parse(raw) as unknown;
    if (Array.isArray(arr) && typeof arr[0] === 'string' && arr[0].trim()) {
      const uri = arr[0].trim();
      const cleaned = uri.replace(/^file:\/\/\//i, '');
      try {
        return decodeURIComponent(cleaned).replace(/\//g, '\\');
      } catch {
        return cleaned;
      }
    }
  } catch {
    if (raw.trim()) return raw.trim();
  }
  return undefined;
}

export async function readConversationSummariesDb(
  dbPath: string,
  source: AgSource
): Promise<{ rows: ConversationMeta[]; changed: boolean }> {
  const sig = getDbFileSignature(dbPath);
  if (!sig) return { rows: [], changed: false };

  const cached = dbCache.get(dbPath);
  if (cached && cached.sig === sig) {
    return { rows: cached.rows, changed: false };
  }

  try {
    const SQL = await getSql();
    const rawDbBuf = fs.readFileSync(dbPath);
    const walPath = `${dbPath}-wal`;
    let walBuf: Buffer | null = null;
    if (fs.existsSync(walPath)) {
      try {
        walBuf = fs.readFileSync(walPath);
      } catch {
        walBuf = null;
      }
    }
    const mergedBuf = applyWalToDbBuffer(rawDbBuf, walBuf);
    const db = new SQL.Database(mergedBuf);
    try {
      const stmt = db.prepare(`
        SELECT
          conversation_id,
          title,
          preview,
          workspace_uris,
          status,
          parent_conversation_id,
          not_fully_idle,
          last_modified_time
        FROM conversation_summaries
        ORDER BY last_modified_time DESC
        LIMIT 300
      `);

      const results: ConversationMeta[] = [];
      while (stmt.step()) {
        const row = stmt.getAsObject() as Record<string, unknown>;
        const id = String(row.conversation_id ?? '');
        if (!id) continue;
        const lastModRaw = String(row.last_modified_time ?? '');
        const lastModifiedAt =
          lastModRaw && !Number.isNaN(Date.parse(lastModRaw))
            ? Date.parse(lastModRaw)
            : 0;
        results.push({
          conversationId: id,
          title: String(row.title ?? '').trim(),
          preview: String(row.preview ?? '').trim() || undefined,
          workspace: parseWorkspaceUri(String(row.workspace_uris ?? '')),
          source,
          status: String(row.status ?? ''),
          parentConversationId:
            String(row.parent_conversation_id ?? '').trim() || undefined,
          notFullyIdle: Boolean(row.not_fully_idle),
          lastModifiedAt
        });
      }
      stmt.free();
      dbCache.set(dbPath, { sig, rows: results });
      return { rows: results, changed: true };
    } finally {
      db.close();
    }
  } catch {
    return { rows: cached?.rows ?? [], changed: false };
  }
}
