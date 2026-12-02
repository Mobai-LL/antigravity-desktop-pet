import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function waitFor(check, description) {
  const deadline = Date.now() + 25_000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${description}`, { cause: lastError });
}

const appPath = process.argv[2];
assert(appPath, 'Pass the path to the installed .app bundle');
const executable = path.join(appPath, 'Contents', 'MacOS', 'Antigravity Catgirl Pet');
const resources = path.join(appPath, 'Contents', 'Resources');
const dataDir = await mkdtemp(path.join(tmpdir(), 'agpet-smoke-'));
const environment = { ...process.env, AGPET_DATA_DIR: dataDir };
const origin = 'http://127.0.0.1:9222';
const app = spawn(executable, ['--remote-debugging-port=9222'], {
  env: environment,
  stdio: 'inherit'
});
let socket;

try {
  const petPage = await waitFor(async () => {
    const response = await fetch(`${origin}/json/list`, { signal: AbortSignal.timeout(1_000) });
    const pages = await response.json();
    return pages.find((page) => page.type === 'page' && page.url.endsWith('#/pet'));
  }, 'the packaged pet renderer');
  socket = new WebSocket(petPage.webSocketDebuggerUrl);
  await once(socket, 'open', { signal: AbortSignal.timeout(5_000) });
  let messageId = 0;
  async function evaluate(expression) {
    const id = ++messageId;
    const response = once(socket, 'message', { signal: AbortSignal.timeout(5_000) });
    socket.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression, awaitPromise: true, returnByValue: true }
    }));
    const [{ data }] = await response;
    const message = JSON.parse(data);
    assert.equal(message.id, id);
    assert(!message.error && !message.result.exceptionDetails, data);
    return message.result.result.value;
  }

  await waitFor(() => evaluate(`
    Array.from(document.querySelectorAll('video')).some((video) =>
      video.src.endsWith('/idle.webm') && video.videoWidth > 0 && video.currentTime > 0)
  `), 'the idle animation to decode and play');

  const reply = execFileSync(executable, [path.join(resources, 'agpet-hook.cjs'), 'PreInvocation'], {
    env: { ...environment, ELECTRON_RUN_AS_NODE: '1' },
    input: JSON.stringify({ conversationId: 'macos-beta-smoke' }),
    encoding: 'utf8',
    timeout: 10_000
  });
  assert.deepEqual(JSON.parse(reply), {});
  const phase = await waitFor(() => evaluate(`
    agpet.getStatus().then(({ mood }) => mood.phase === 'thinking' && mood.phase)
  `), 'the packaged bridge to deliver a simulated thinking event');
  assert.equal(phase, 'thinking');
  console.log('Packaged app started, played its default animation and processed a synthetic Hook event.');
} finally {
  socket?.close();
  app.kill();
  await once(app, 'exit', { signal: AbortSignal.timeout(5_000) }).catch(() => {});
  await rm(dataDir, { recursive: true, force: true });
}
