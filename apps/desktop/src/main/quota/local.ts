import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { QuotaSnapshot } from '@agpet/core';
import { parseQuotaResponse } from './response';

const exec = promisify(execFile);
const servicePath = '/exa.language_server_pb.LanguageServerService/';
const maxResponseBytes = 2 * 1024 * 1024;
const empty = (): QuotaSnapshot => ({ gemini: {}, claudeGpt: {} });

interface LanguageServer {
  pid: number;
  priority: number;
  csrfToken?: string;
}

interface Listener {
  hostname: '127.0.0.1' | '::1';
  port: number;
  tls?: boolean;
}

interface HubDiscovery {
  pid: number;
  httpsPort?: number;
  httpPort?: number;
  csrfToken: string;
}

interface WindowsProcess {
  Name: string;
  ProcessId: number;
  ExecutablePath: string | null;
  CommandLine: string | null;
}

function languageServer(row: WindowsProcess): LanguageServer | undefined {
  if (!row || !Number.isInteger(row.ProcessId) || row.ProcessId <= 0) return;
  const command = row.CommandLine ?? '';
  const dir = command.match(/(?:^|\s)--app_data_dir(?:=|\s+)"?(antigravity(?:-ide|-cli)?)(?:"|\s|$)/i)?.[1]?.toLowerCase();
  const isCli = row.Name?.toLowerCase() === 'agy.exe' || dir === 'antigravity-cli';
  const isAntigravityPath = /[\\/]antigravity(?:[ _-]ide)?[\\/]/i.test(row.ExecutablePath ?? '');
  if (!dir && !isAntigravityPath && !isCli) return;
  const csrfToken = command.match(/(?:^|\s)--csrf_token(?:=|\s+)"?([a-z0-9_-]+)(?:"|\s|$)/i)?.[1];
  return { pid: row.ProcessId, priority: dir === 'antigravity' ? 0 : isCli ? 1 : 2, csrfToken };
}

async function discoverWindowsServers(): Promise<LanguageServer[]> {
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const { stdout } = await exec(path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
    '-NoProfile', '-NonInteractive', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name LIKE 'language_server%.exe' OR Name = 'agy.exe'\" | " +
      'Select-Object Name, ProcessId, ExecutablePath, CommandLine | ConvertTo-Json -Compress'
  ], { windowsHide: true, timeout: 5_000 });
  if (!stdout.trim()) return [];
  const rows = JSON.parse(stdout) as WindowsProcess | WindowsProcess[];
  return (Array.isArray(rows) ? rows : [rows])
    .map(languageServer)
    .filter((server): server is LanguageServer => server !== undefined)
    .sort((a, b) => a.priority - b.priority || b.pid - a.pid);
}

function listenersFor(table: string, pid: number): Listener[] {
  const listeners = new Map<string, Listener>();
  for (const line of table.split(/\r?\n/)) {
    const [, local, foreign, , owner] = line.trim().split(/\s+/);
    if (Number(owner) !== pid || !foreign?.endsWith(':0')) continue;
    const match = local?.match(/^(127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)$/);
    if (!match) continue;
    const port = Number(match[2]);
    if (port < 1 || port > 65535) continue;
    const hostname = match[1].startsWith('[') ? '::1' : '127.0.0.1';
    listeners.set(hostname + ':' + port, { hostname, port });
  }
  return [...listeners.values()];
}

async function readHubs(): Promise<HubDiscovery[]> {
  const hubs: HubDiscovery[] = [];
  for (const source of ['antigravity', 'antigravity-cli', 'antigravity-ide']) {
    const dir = path.join(os.homedir(), '.gemini', source, 'daemon');
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || !/^hub_\d+\.json$/.test(entry.name)) continue;
      try {
        const hub = JSON.parse(await fs.readFile(path.join(dir, entry.name), 'utf8')) as Partial<HubDiscovery>;
        if (typeof hub.pid === 'number' && Number.isSafeInteger(hub.pid) && hub.pid > 0 &&
            typeof hub.csrfToken === 'string' && /^[\x21-\x7e]{1,256}$/.test(hub.csrfToken)) {
          hubs.push({ pid: hub.pid, httpsPort: hub.httpsPort, httpPort: hub.httpPort, csrfToken: hub.csrfToken });
        }
      } catch {
        // The server can remove its discovery file between listing and reading it.
      }
    }
  }
  return hubs;
}

export function hubListeners(hub: HubDiscovery, pid: number, listeners: Listener[]): Listener[] {
  if (hub.pid !== pid) return [];
  const httpsListener = listeners.find((listener) => listener.port === hub.httpsPort);
  const httpListener = listeners.find((listener) => listener.port === hub.httpPort);
  return [
    ...(httpsListener ? [{ ...httpsListener, tls: true }] : []),
    ...(httpListener ? [{ ...httpListener, tls: false }] : [])
  ];
}

function requestQuota(
  listener: Listener,
  method: 'RetrieveUserQuotaSummary' | 'GetUserStatus',
  csrfToken: string | undefined,
  tls: boolean
): Promise<unknown> {
  const body = JSON.stringify(method === 'RetrieveUserQuotaSummary'
    ? { forceRefresh: true }
    : { metadata: { ideName: 'antigravity', extensionName: 'antigravity', locale: 'en' } });
  const transport = tls ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.request({
      hostname: listener.hostname,
      port: listener.port,
      method: 'POST',
      path: servicePath + method,
      agent: false,
      // The local language server uses a self-signed certificate. The listener
      // is restricted to loopback and matched to the Antigravity process.
      rejectUnauthorized: false,
      headers: {
        'Content-Type': 'application/json',
        'Connect-Protocol-Version': '1',
        'Content-Length': Buffer.byteLength(body),
        ...(csrfToken ? { 'X-Codeium-Csrf-Token': csrfToken } : {})
      }
    }, (response) => {
      response.on('error', reject);
      if (response.statusCode !== 200) {
        response.resume();
        resolve(null);
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > maxResponseBytes) {
          request.destroy(new Error('Quota response too large'));
        } else {
          chunks.push(chunk);
        }
      });
      response.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          resolve(null);
        }
      });
    });
    const deadline = setTimeout(() => request.destroy(new Error('Quota request timed out')), 3_000);
    request.on('close', () => clearTimeout(deadline));
    request.on('error', reject);
    request.end(body);
  });
}

function windowCount(snapshot: QuotaSnapshot): number {
  return Object.keys(snapshot.gemini).length + Object.keys(snapshot.claudeGpt).length;
}

export async function readQuotaFromListener(listener: Listener, csrfToken?: string): Promise<QuotaSnapshot> {
  let tls = listener.tls ?? true;
  let summary: unknown;
  try {
    summary = await requestQuota(listener, 'RetrieveUserQuotaSummary', csrfToken, tls);
  } catch (error) {
    // Older Windows builds also expose the Connect service on plain loopback HTTP.
    const code = (error as NodeJS.ErrnoException).code;
    if (listener.tls !== undefined || (code !== 'EPROTO' && code !== 'ERR_SSL_WRONG_VERSION_NUMBER' &&
        code !== 'ECONNRESET')) return empty();
    tls = false;
    summary = await requestQuota(listener, 'RetrieveUserQuotaSummary', csrfToken, tls).catch(() => null);
  }
  const measured = parseQuotaResponse(summary);
  if (windowCount(measured) === 4) return measured;
  const status = await requestQuota(listener, 'GetUserStatus', csrfToken, tls).catch(() => null);
  const fallback = parseQuotaResponse(status);
  return {
    gemini: { ...fallback.gemini, ...measured.gemini },
    claudeGpt: { ...fallback.claudeGpt, ...measured.claudeGpt }
  };
}

async function readLocalQuota(): Promise<QuotaSnapshot> {
  if (process.platform !== 'win32') return empty();
  const servers = await discoverWindowsServers();
  if (!servers.length) return empty();
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const { stdout } = await exec(path.join(system32, 'netstat.exe'), ['-ano'], {
    windowsHide: true,
    timeout: 5_000
  });
  const hubs = await readHubs();
  for (const server of servers) {
    const owned = listenersFor(stdout, server.pid);
    // New Windows builds publish a per-process connection record instead of
    // passing their CSRF token on the command line.
    for (const hub of hubs) {
      for (const listener of hubListeners(hub, server.pid, owned)) {
        const snapshot = await readQuotaFromListener(listener, hub.csrfToken);
        if (windowCount(snapshot)) return snapshot;
      }
    }
    if (!server.csrfToken) continue;
    const snapshots = await Promise.all(
      owned.map((listener) => readQuotaFromListener(listener, server.csrfToken))
    );
    const best = snapshots.sort((a, b) => windowCount(b) - windowCount(a))[0];
    if (best && windowCount(best)) return best;
  }
  return empty();
}

export function createLocalQuotaReader(): () => Promise<QuotaSnapshot> {
  let pending: Promise<QuotaSnapshot> | undefined;
  return () => {
    pending ??= readLocalQuota().catch(empty).finally(() => { pending = undefined; });
    return pending;
  };
}
