import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { getPluginInstallDir } from '../paths';

function resolveHookScriptPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'agpet-hook.cjs');
  }
  // Dev mode: repo root is ../../ from apps/desktop
  return path.resolve(app.getAppPath(), '..', '..', 'packages', 'hook-bridge', 'agpet-hook.cjs');
}

function resolvePluginTemplateDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'plugin', 'antigravity-catgirl-pet');
  }
  return path.resolve(app.getAppPath(), '..', '..', 'plugin', 'antigravity-catgirl-pet');
}

export function isPluginInstalled(): boolean {
  const dir = getPluginInstallDir();
  return (
    fs.existsSync(path.join(dir, 'plugin.json')) &&
    fs.existsSync(path.join(dir, 'hooks.json'))
  );
}

export function installHookPlugin(): { ok: boolean; pluginPath: string; message: string } {
  const targetDir = getPluginInstallDir();
  const templateDir = resolvePluginTemplateDir();
  const hookScript = resolveHookScriptPath();

  if (!fs.existsSync(hookScript)) {
    return {
      ok: false,
      pluginPath: targetDir,
      message: `未找到桥接脚本：${hookScript}`
    };
  }

  fs.mkdirSync(targetDir, { recursive: true });

  // Write a tiny launcher script inside the plugin dir so hooks.json stays clean
  const launcherName = process.platform === 'win32' ? 'agpet-hook.cmd' : 'agpet-hook.sh';
  const launcherPath = path.join(targetDir, launcherName);

  if (process.platform === 'win32') {
    const runnerLine = app.isPackaged
      ? `set "ELECTRON_RUN_AS_NODE=1"\r\n"${process.execPath}" "${hookScript}" %*`
      : `node "${hookScript}" %*`;
    fs.writeFileSync(launcherPath, `@echo off\r\n${runnerLine}\r\n`, 'utf8');
  } else {
    const runnerLine = app.isPackaged
      ? `ELECTRON_RUN_AS_NODE=1 "${process.execPath}" "${hookScript}" "$@"`
      : `node "${hookScript}" "$@"`;
    fs.writeFileSync(launcherPath, `#!/usr/bin/env sh\n${runnerLine}\n`, { mode: 0o755 });
  }

  // Copy plugin.json & README.md
  for (const name of ['plugin.json', 'README.md']) {
    const src = path.join(templateDir, name);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetDir, name));
    }
  }

  // Materialize hooks.json with concrete command path.
  // In dev mode, call `node "<hookScript>"` directly (faster than cmd.exe wrapper, avoids quoting quirks).
  const hooksTemplate = fs.readFileSync(path.join(templateDir, 'hooks.json'), 'utf8');
  const rawCommand = app.isPackaged
    ? `"${launcherPath}"`
    : `node "${hookScript.replace(/\\/g, '/')}"`;
  const escapedCommand = rawCommand.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const renderedHooks = hooksTemplate.replaceAll('__AGPET_HOOK_CMD__', escapedCommand);
  fs.writeFileSync(path.join(targetDir, 'hooks.json'), renderedHooks, 'utf8');

  return {
    ok: true,
    pluginPath: targetDir,
    message: '插件已安装！在 Antigravity 发一条消息即可看到实时联动喵~'
  };
}

export function uninstallHookPlugin(): { ok: boolean; pluginPath: string; message: string } {
  const targetDir = getPluginInstallDir();
  try {
    if (fs.existsSync(targetDir)) {
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
    return {
      ok: true,
      pluginPath: targetDir,
      message: '已卸载 Hook 插件'
    };
  } catch (err) {
    return {
      ok: false,
      pluginPath: targetDir,
      message: `卸载失败：${err instanceof Error ? err.message : String(err)}`
    };
  }
}
