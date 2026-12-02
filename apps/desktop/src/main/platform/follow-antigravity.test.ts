import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, vi } from 'vitest';
import { BridgeServer } from '../bridge/server';

test.skipIf(process.platform !== 'win32')('follows restarts and quits after five continuous seconds offline', () => {
  const tempRoot = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(tempRoot, 'agpet-watcher-test-'));
  try {
    const compiler = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
    const watcher = path.resolve(__dirname, '../../../installer/AntigravityWatcher.cs');
    const fixture = path.join(dir, 'LifecycleTest.cs');
    const exe = path.join(dir, 'LifecycleTest.exe');
    fs.writeFileSync(fixture, `
using System;

internal static class LifecycleTest
{
    private static void Main()
    {
        var lifecycle = new AntigravityWatcher.Lifecycle();
        Check(lifecycle.Update(false, 0), null);
        Check(lifecycle.Update(true, 500), AntigravityWatcher.LaunchArgument);
        Check(lifecycle.Update(true, 1000), null);
        Check(lifecycle.Update(false, 2000), null);
        Check(lifecycle.Update(false, 6500), null);
        Check(lifecycle.Update(true, 6999), AntigravityWatcher.LaunchArgument);
        Check(lifecycle.Update(true, 7000), null);
        Check(lifecycle.Update(false, 9000), null);
        Check(lifecycle.Update(null, 12000), null);
        Check(lifecycle.Update(false, 13999), null);
        Check(lifecycle.Update(false, 14000), AntigravityWatcher.QuitArgument);
        Check(lifecycle.Update(false, 14500), null);
        Check(lifecycle.Update(true, 16000), AntigravityWatcher.LaunchArgument);
    }

    private static void Check(string actual, string expected)
    {
        if (actual != expected) throw new Exception("Expected " + expected + ", received " + actual);
    }
}
`);
    execFileSync(compiler, [
      '/nologo', '/main:LifecycleTest', '/reference:System.Web.Extensions.dll', `/out:${exe}`, watcher, fixture
    ], { windowsHide: true });
    execFileSync(exe, { windowsHide: true });
  } finally {
    const resolved = fs.realpathSync(dir);
    if (path.dirname(resolved) === tempRoot && path.basename(resolved).startsWith('agpet-watcher-test-')) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
});

test('requires the local bridge token to request a follow-mode quit', async () => {
  const tempRoot = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(tempRoot, 'agpet-watcher-test-'));
  const previousDir = process.env.AGPET_DATA_DIR;
  process.env.AGPET_DATA_DIR = dir;
  const onQuit = vi.fn();
  const server = new BridgeServer(vi.fn(), onQuit);

  try {
    await server.start();
    const { port, bridgeFilePath } = server.getInfo();
    const { token } = JSON.parse(fs.readFileSync(bridgeFilePath, 'utf8'));
    const url = `http://127.0.0.1:${port}/v1/follow/quit`;
    const denied = await fetch(url, { method: 'POST' });
    expect(denied.status).toBe(401);
    await denied.text();
    expect(onQuit).not.toHaveBeenCalled();

    const allowed = await fetch(url, { method: 'POST', headers: { 'X-Agpet-Token': token } });
    expect(allowed.status).toBe(204);
    await vi.waitFor(() => expect(onQuit).toHaveBeenCalledOnce());
  } finally {
    server.stop();
    if (previousDir === undefined) delete process.env.AGPET_DATA_DIR;
    else process.env.AGPET_DATA_DIR = previousDir;
    const resolved = fs.realpathSync(dir);
    if (path.dirname(resolved) === tempRoot && path.basename(resolved).startsWith('agpet-watcher-test-')) {
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
});
