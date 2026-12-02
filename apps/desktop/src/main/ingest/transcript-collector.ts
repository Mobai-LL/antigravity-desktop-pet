import fs from 'node:fs';
import path from 'node:path';
import {
  computeDashboardStats,
  parseTranscriptChunk,
  type AgSource,
  type AppSettings,
  type ConversationMeta,
  type DashboardStats,
  type TranscriptLiveTail,
  type TranscriptResponseRecord
} from '@agpet/core';
import { discoverAntigravitySources } from '../paths';
import { readConversationSummariesDb } from './summaries-db';

interface FileCursor {
  offset: number;
  size: number;
  mtimeMs: number;
  conversationId: string;
  source: AgSource;
}

export class AntigravityDataCollector {
  private cursors = new Map<string, FileCursor>();
  private recordsByKey = new Map<string, TranscriptResponseRecord>();
  private fallbackTitles = new Map<string, string>();
  private metas = new Map<string, ConversationMeta>();
  private dbReadable = false;
  private transcriptCount = 0;
  private initialScanDone = false;

  async refresh(settings: AppSettings, includeDb = true): Promise<{
    stats: DashboardStats;
    metas: ConversationMeta[];
    tails: TranscriptLiveTail[];
    isInitialScan: boolean;
    changed: boolean;
  }> {
    const sources = discoverAntigravitySources().filter((s) => s.exists);
    const isInitialScan = !this.initialScanDone;
    let changed = false;

    // 1. Read conversation_summaries.db (including live -wal frames, cached by file stat signature)
    const freshMetas: ConversationMeta[] = [];
    let dbChanged = false;
    if (includeDb) {
      let anyDb = false;
      for (const src of sources) {
        const dbPath = path.join(src.path, 'conversation_summaries.db');
        if (fs.existsSync(dbPath)) {
          const res = await readConversationSummariesDb(dbPath, src.source);
          if (res.rows.length > 0) anyDb = true;
          if (res.changed) dbChanged = true;
          for (const r of res.rows) {
            freshMetas.push(r);
            this.metas.set(r.conversationId, r);
          }
        }
      }
      this.dbReadable = anyDb;
      if (dbChanged) changed = true;
    }

    // 2. Incrementally scan brain/*/transcript.jsonl (fast statSync check)
    let count = 0;
    const freshTails: TranscriptLiveTail[] = [];
    for (const src of sources) {
      const brainDir = path.join(src.path, 'brain');
      if (!fs.existsSync(brainDir)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(brainDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const conversationId = entry.name;
        const logPath = path.join(
          brainDir,
          conversationId,
          '.system_generated',
          'logs',
          'transcript.jsonl'
        );
        if (!fs.existsSync(logPath)) continue;
        count += 1;

        let stat: fs.Stats;
        try {
          stat = fs.statSync(logPath);
        } catch {
          continue;
        }

        const prev = this.cursors.get(logPath);
        if (prev && prev.size === stat.size && prev.mtimeMs === stat.mtimeMs) {
          continue;
        }

        const startOffset = prev && stat.size >= prev.offset ? prev.offset : 0;
        const toRead = stat.size - startOffset;
        if (toRead <= 0) continue;

        try {
          const fd = fs.openSync(logPath, 'r');
          const buf = Buffer.allocUnsafe(toRead);
          const bytesRead = fs.readSync(fd, buf, 0, toRead, startOffset);
          fs.closeSync(fd);

          const parsed = parseTranscriptChunk(
            buf.subarray(0, bytesRead),
            conversationId,
            src.source
          );

          if (parsed.fallbackTitle && !this.fallbackTitles.has(conversationId)) {
            this.fallbackTitles.set(conversationId, parsed.fallbackTitle);
          }

          if (parsed.latestTail) {
            freshTails.push(parsed.latestTail);
            changed = true;
          }

          for (const rec of parsed.records) {
            const key = `${rec.conversationId}:${rec.stepIndex}`;
            this.recordsByKey.set(key, rec);
            changed = true;
          }

          this.cursors.set(logPath, {
            offset: startOffset + parsed.consumedBytes,
            size: stat.size,
            mtimeMs: stat.mtimeMs,
            conversationId,
            source: src.source
          });
        } catch {
          // ignore transient read error while file is being written
        }
      }
    }
    this.transcriptCount = count;
    this.initialScanDone = true;

    // Ensure conversations without DB entry still have readable titles from transcript USER_INPUT
    for (const [convId, fallbackTitle] of this.fallbackTitles.entries()) {
      const existing = this.metas.get(convId);
      if (!existing) {
        this.metas.set(convId, {
          conversationId: convId,
          title: fallbackTitle,
          source: 'app',
          status: 'CASCADE_RUN_STATUS_IDLE',
          notFullyIdle: false,
          lastModifiedAt: Date.now()
        });
      } else if (!existing.title) {
        existing.title = fallbackTitle;
      }
    }

    const stats = computeDashboardStats(
      Array.from(this.recordsByKey.values()),
      this.metas,
      settings
    );

    return { stats, metas: freshMetas, tails: freshTails, isInitialScan, changed };
  }

  getStats(settings: AppSettings): DashboardStats {
    return computeDashboardStats(
      Array.from(this.recordsByKey.values()),
      this.metas,
      settings
    );
  }

  getConversationMeta(conversationId: string): ConversationMeta | undefined {
    return this.metas.get(conversationId);
  }

  getInfo(): {
    dbReadable: boolean;
    transcriptCount: number;
    totalResponsesIndexed: number;
  } {
    return {
      dbReadable: this.dbReadable,
      transcriptCount: this.transcriptCount,
      totalResponsesIndexed: this.recordsByKey.size
    };
  }
}
