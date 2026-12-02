#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

function getDataDir() {
  if (process.env.AGPET_DATA_DIR) return process.env.AGPET_DATA_DIR;
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'AntigravityCatgirlPet');
  }
  return path.join(os.homedir(), '.local', 'share', 'antigravity-catgirl-pet');
}

function readBridge() {
  const file = path.join(getDataDir(), 'bridge.json');
  if (!fs.existsSync(file)) {
    throw new Error(`未找到 ${file}，请先启动桌宠应用 (npm run dev)`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function sendEvent(bridge, event) {
  return new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify({ ...event, ts: Date.now() }), 'utf8');
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: Number(bridge.port),
        path: '/v1/events',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': body.length,
          'X-Agpet-Token': String(bridge.token)
        }
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }
    );
    req.on('error', reject);
    req.end(body);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runDemo() {
  const bridge = readBridge();
  const convId = 'demo-' + Math.random().toString(16).slice(2, 8);
  const steps = [
    {
      label: '1. SessionStart (挥手打招呼)',
      delay: 1800,
      event: {
        kind: 'SessionStart',
        conversationId: convId,
        source: 'app',
        model: 'claude-opus-5-5-medium',
        workspace: 'D:\\AntigravityPet'
      }
    },
    {
      label: '2. PreInvocation (思考中)',
      delay: 2000,
      event: {
        kind: 'PreInvocation',
        conversationId: convId,
        source: 'app',
        model: 'claude-opus-5-5-medium',
        workspace: 'D:\\AntigravityPet'
      }
    },
    {
      label: '3. PreToolUse: search_web (查资料)',
      delay: 2200,
      event: {
        kind: 'PreToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'search_web', category: 'read', brief: 'Electron transparent click-through' }
      }
    },
    {
      label: '4. PreToolUse: write_file (写代码)',
      delay: 2200,
      event: {
        kind: 'PreToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'write_file', category: 'write', brief: 'src/renderer/CatgirlPet.tsx' }
      }
    },
    {
      label: '5. PreToolUse: run_command (跑终端命令)',
      delay: 2200,
      event: {
        kind: 'PreToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'run_command', category: 'command', brief: 'npm test' }
      }
    },
    {
      label: '6. PostToolUse: error (命令报错 -> 慌张)',
      delay: 2400,
      event: {
        kind: 'PostToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'run_command', category: 'command', brief: 'npm test' },
        error: 'AssertionError: expected 200 to be 201'
      }
    },
    {
      label: '7. PreToolUse: edit_file (修复 Bug)',
      delay: 2000,
      event: {
        kind: 'PreToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'edit_file', category: 'write', brief: '修复状态码断言' }
      }
    },
    {
      label: '8. Stop (任务完成 -> 欢呼 + ❗未读提醒)',
      delay: 500,
      event: {
        kind: 'Stop',
        conversationId: convId,
        source: 'app',
        stop: { reason: 'model_stop', fullyIdle: true }
      }
    }
  ];

  console.log(`已连接桌宠桥接服务 127.0.0.1:${bridge.port}，开始模拟完整任务流程...\n`);
  for (const step of steps) {
    const code = await sendEvent(bridge, step.event);
    console.log(`[HTTP ${code}] ${step.label}`);
    await sleep(step.delay);
  }
  console.log('\n模拟完成！你可以点击桌面猫娘头顶的 ❗ 或气泡来标记已读。');
}

runDemo().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
