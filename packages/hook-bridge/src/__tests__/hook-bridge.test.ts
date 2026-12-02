import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HOOK_SCRIPT = path.resolve(__dirname, '../../agpet-hook.cjs');
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agpet-hook-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('agpet-hook.cjs', () => {
  it('outputs pass-through JSON and spools when pet is offline', () => {
    const dataDir = makeTempDir();
    const input = JSON.stringify({
      conversationId: 'conv-abc-123',
      workspacePaths: ['D:\\AntigravityPet'],
      transcriptPath: 'C:\\Users\\u\\.gemini\\antigravity\\brain\\conv-abc-123\\.system_generated\\logs\\transcript.jsonl',
      modelName: 'claude-opus-5-5-medium',
      lastUserInput: 'TOP_SECRET_PROMPT_SHOULD_NOT_BE_STORED',
      toolCall: {
        name: 'run_command',
        args: { CommandLine: 'npm test' }
      }
    });

    const res = spawnSync(process.execPath, [HOOK_SCRIPT, 'PostToolUse'], {
      input,
      encoding: 'utf8',
      env: { ...process.env, AGPET_DATA_DIR: dataDir }
    });

    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout.trim())).toEqual({});

    const spoolRaw = fs.readFileSync(path.join(dataDir, 'spool.jsonl'), 'utf8');
    expect(spoolRaw).not.toContain('TOP_SECRET_PROMPT');
    const event = JSON.parse(spoolRaw.trim());
    expect(event.kind).toBe('PostToolUse');
    expect(event.source).toBe('app');
    expect(event.tool).toEqual({
      name: 'run_command',
      category: 'command',
      brief: 'npm test'
    });
  });

  it('POSTs event to local bridge when running', async () => {
    const dataDir = makeTempDir();
    const token = 'test-token-123';
    const received: Array<{ token: string | undefined; body: unknown }> = [];

    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        received.push({
          token: req.headers['x-agpet-token'] as string | undefined,
          body: JSON.parse(Buffer.concat(chunks).toString('utf8'))
        });
        res.writeHead(200);
        res.end('{"ok":true}');
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    fs.writeFileSync(
      path.join(dataDir, 'bridge.json'),
      JSON.stringify({ port: addr.port, token }),
      'utf8'
    );

    try {
      const res = await new Promise<{ status: number | null; stdout: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [HOOK_SCRIPT, 'Stop'], {
          env: { ...process.env, AGPET_DATA_DIR: dataDir }
        });
        let stdout = '';
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
          stdout += chunk;
        });
        child.on('error', reject);
        child.on('close', (code) => resolve({ status: code, stdout }));
        child.stdin.end(
          JSON.stringify({
            conversationId: 'conv-xyz',
            terminationReason: 'model_stop',
            fullyIdle: true
          })
        );
      });

      expect(res.status).toBe(0);
      expect(JSON.parse(res.stdout.trim())).toEqual({ decision: '' });
      expect(received).toHaveLength(1);
      expect(received[0].token).toBe(token);
      expect((received[0].body as { kind: string; stop: { fullyIdle: boolean } }).kind).toBe('Stop');
      expect((received[0].body as { stop: { fullyIdle: boolean } }).stop.fullyIdle).toBe(true);
    } finally {
      server.close();
    }
  });
});
