import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { HookEvent, HookKind } from '@agpet/core';
import { getAppDataDir, getBridgeFilePath, getSpoolFilePath } from '../paths';

const SPOOL_REPLAY_WINDOW_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 64 * 1024;

export class BridgeServer {
  private server: http.Server | null = null;
  private token = crypto.randomBytes(32).toString('hex');
  private port = 0;
  private eventsReceived = 0;
  private lastEventAt?: number;
  private lastEventKind?: HookKind;

  constructor(
    private readonly onEvent: (event: HookEvent) => void,
    private readonly onFollowQuit?: () => void
  ) {}

  async start(): Promise<void> {
    fs.mkdirSync(getAppDataDir(), { recursive: true });

    this.server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/v1/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            ok: true,
            port: this.port,
            eventsReceived: this.eventsReceived
          })
        );
        return;
      }

      const followQuit = req.url === '/v1/follow/quit' ? this.onFollowQuit : undefined;
      if (req.method === 'POST' && (req.url === '/v1/events' || followQuit)) {
        const headerToken = req.headers['x-agpet-token'];
        if (typeof headerToken !== 'string' || headerToken !== this.token) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end('{"error":"unauthorized"}');
          return;
        }

        if (followQuit) {
          res.writeHead(204);
          res.end(followQuit);
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size <= MAX_BODY_BYTES) {
            chunks.push(chunk);
          }
        });
        req.on('end', () => {
          if (size > MAX_BODY_BYTES) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end('{"error":"payload_too_large"}');
            return;
          }
          try {
            const raw = Buffer.concat(chunks).toString('utf8');
            const event = JSON.parse(raw) as HookEvent;
            if (!event || !event.kind || !event.conversationId) {
              res.writeHead(400, { 'Content-Type': 'application/json' });
              res.end('{"error":"invalid_event"}');
              return;
            }
            this.recordAndEmit(event);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"ok":true}');
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end('{"error":"invalid_json"}');
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(0, '127.0.0.1', () => {
        const addr = this.server!.address() as AddressInfo;
        this.port = addr.port;
        resolve();
      });
    });

    this.writeBridgeFile();
  }

  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    try {
      const file = getBridgeFilePath();
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
      }
    } catch {
      // ignore cleanup error
    }
  }

  getInfo(): {
    port: number;
    bridgeFilePath: string;
    eventsReceived: number;
    lastEventAt?: number;
    lastEventKind?: HookKind;
  } {
    return {
      port: this.port,
      bridgeFilePath: getBridgeFilePath(),
      eventsReceived: this.eventsReceived,
      lastEventAt: this.lastEventAt,
      lastEventKind: this.lastEventKind
    };
  }

  private recordAndEmit(event: HookEvent): void {
    this.eventsReceived += 1;
    this.lastEventAt = Date.now();
    this.lastEventKind = event.kind;
    this.onEvent(event);
  }

  private writeBridgeFile(): void {
    const file = getBridgeFilePath();
    const tmp = `${file}.tmp`;
    const payload = JSON.stringify(
      {
        port: this.port,
        token: this.token,
        pid: process.pid,
        startedAt: Date.now()
      },
      null,
      2
    );
    fs.writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  replaySpool(): void {
    const spoolPath = getSpoolFilePath();
    if (!fs.existsSync(spoolPath)) return;
    try {
      const content = fs.readFileSync(spoolPath, 'utf8');
      fs.writeFileSync(spoolPath, '', 'utf8');
      const cutoff = Date.now() - SPOOL_REPLAY_WINDOW_MS;
      for (const line of content.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const event = JSON.parse(line) as HookEvent;
          if (event && event.kind && (event.ts ?? 0) >= cutoff) {
            this.recordAndEmit(event);
          }
        } catch {
          // skip malformed spool line
        }
      }
    } catch {
      // ignore spool replay failure
    }
  }
}
