#!/usr/bin/env node
'use strict';

/**
 * Antigravity Hook Bridge (zero external dependencies).
 *
 * Guarantees:
 * 1. Immediately writes a pass-through JSON decision to stdout so Antigravity
 *    is never blocked or modified.
 * 2. Strips sensitive / large fields (e.g. lastUserInput, file contents).
 * 3. Forwards compact event to local pet HTTP bridge (timeout 150ms) or
 *    appends to spool.jsonl when pet is offline.
 * 4. Always exits with code 0.
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const VALID_KINDS = new Set([
  'SessionStart',
  'PreInvocation',
  'PostInvocation',
  'PreToolUse',
  'PostToolUse',
  'Stop'
]);

const MAX_SPOOL_BYTES = 1024 * 1024; // 1 MB

function getDataDir() {
  if (process.env.AGPET_DATA_DIR) {
    return process.env.AGPET_DATA_DIR;
  }
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'AntigravityCatgirlPet');
  }
  return path.join(os.homedir(), '.local', 'share', 'antigravity-catgirl-pet');
}

function passThroughResponse(kind) {
  // Never auto-approve tool calls ("allow" would bypass Antigravity's permission checks)
  if (kind === 'PreToolUse') return '{"decision":"ask"}\n';
  if (kind === 'Stop') return '{"decision":""}\n';
  return '{}\n';
}

function classifyTool(toolName) {
  const n = String(toolName || '').trim();
  if (/^(write_to_file|write_file|edit_file|replace_file_content|multi_replace_file_content)$/i.test(n)) {
    return 'write';
  }
  if (/^(run_command|manage_task|schedule)$/i.test(n)) return 'command';
  if (/^(view_file|read_file|list_dir|find_by_name|grep_search|search_web|read_url_content|read_resource|list_resources)$/i.test(n)) {
    return 'read';
  }
  if (/^browser_/i.test(n)) return 'browse';
  if (/^(invoke_subagent|define_subagent|send_message|manage_subagents|swarm|run_workflow)$/i.test(n)) {
    return 'agent';
  }
  if (/^(ask_question|ask_permission)$/i.test(n)) return 'ask';
  return 'other';
}

function inferSource(transcriptPath) {
  if (!transcriptPath) return 'unknown';
  const norm = String(transcriptPath).replace(/\\/g, '/').toLowerCase();
  if (norm.includes('/antigravity-cli/')) return 'cli';
  if (norm.includes('/antigravity-ide/')) return 'ide';
  if (norm.includes('/antigravity/')) return 'app';
  return 'unknown';
}

function extractToolBrief(toolCall) {
  if (!toolCall || typeof toolCall !== 'object') return undefined;
  const args = toolCall.args || {};
  const candidates = [
    args.toolSummary,
    args.CommandLine,
    args.query,
    args.TargetFile,
    args.Path,
    args.AbsolutePath,
    args.Url
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      const clean = c.trim().replace(/\s+/g, ' ');
      return clean.length > 120 ? clean.slice(0, 120) + '…' : clean;
    }
  }
  return undefined;
}

function buildCompactEvent(kind, raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const workspacePaths = Array.isArray(obj.workspacePaths) ? obj.workspacePaths : [];
  const workspace = typeof workspacePaths[0] === 'string' ? workspacePaths[0] : undefined;

  const event = {
    kind,
    conversationId:
      typeof obj.conversationId === 'string' && obj.conversationId
        ? obj.conversationId
        : 'unknown',
    source: inferSource(obj.transcriptPath),
    model: typeof obj.modelName === 'string' ? obj.modelName : undefined,
    workspace,
    ts: Date.now()
  };

  if (obj.toolCall && typeof obj.toolCall === 'object' && obj.toolCall.name) {
    const name = String(obj.toolCall.name);
    event.tool = {
      name,
      category: classifyTool(name),
      brief: extractToolBrief(obj.toolCall)
    };
  }

  if (typeof obj.error === 'string' && obj.error.trim().length > 0) {
    const err = obj.error.trim();
    event.error = err.length > 300 ? err.slice(0, 300) + '…' : err;
  }

  if (kind === 'Stop') {
    event.stop = {
      reason: typeof obj.terminationReason === 'string' ? obj.terminationReason : 'model_stop',
      fullyIdle: typeof obj.fullyIdle === 'boolean' ? obj.fullyIdle : true
    };
  }

  return event;
}

function appendSpool(dataDir, event) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const spoolPath = path.join(dataDir, 'spool.jsonl');
    try {
      const stat = fs.statSync(spoolPath);
      if (stat.size > MAX_SPOOL_BYTES) {
        fs.truncateSync(spoolPath, 0);
      }
    } catch (_) {
      // file does not exist yet
    }
    fs.appendFileSync(spoolPath, JSON.stringify(event) + '\n', 'utf8');
  } catch (_) {
    // never fail
  }
}

function postToBridge(dataDir, event) {
  return new Promise((resolve) => {
    let bridge;
    try {
      const raw = fs.readFileSync(path.join(dataDir, 'bridge.json'), 'utf8');
      bridge = JSON.parse(raw);
    } catch (_) {
      appendSpool(dataDir, event);
      resolve();
      return;
    }

    if (!bridge || !bridge.port || !bridge.token) {
      appendSpool(dataDir, event);
      resolve();
      return;
    }

    const body = Buffer.from(JSON.stringify(event), 'utf8');
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (!ok) appendSpool(dataDir, event);
      resolve();
    };

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(bridge.port),
        path: '/v1/events',
        method: 'POST',
        timeout: 150,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': body.length,
          'X-Agpet-Token': String(bridge.token)
        }
      },
      (res) => {
        res.resume();
        finish(res.statusCode >= 200 && res.statusCode < 300);
      }
    );

    req.on('timeout', () => {
      req.destroy();
      finish(false);
    });
    req.on('error', () => finish(false));
    req.end(body);
  });
}

async function main() {
  const argKind = process.argv[2];
  const kind = VALID_KINDS.has(argKind) ? argKind : 'PreInvocation';

  // Read stdin (bounded)
  let stdinText = '';
  try {
    if (!process.stdin.isTTY) {
      stdinText = fs.readFileSync(0, 'utf8');
    }
  } catch (_) {
    stdinText = '';
  }

  // Immediately output pass-through JSON so Antigravity proceeds cleanly
  process.stdout.write(passThroughResponse(kind));

  let parsed = {};
  if (stdinText.trim()) {
    try {
      parsed = JSON.parse(stdinText);
    } catch (_) {
      parsed = {};
    }
  }

  const event = buildCompactEvent(kind, parsed);
  const dataDir = getDataDir();
  await postToBridge(dataDir, event);
}

main()
  .catch(() => {})
  .finally(() => {
    process.exit(0);
  });
