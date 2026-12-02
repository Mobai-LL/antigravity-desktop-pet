import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgSource } from '@agpet/core';

export function getAppDataDir(): string {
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

export function getBridgeFilePath(): string {
  return path.join(getAppDataDir(), 'bridge.json');
}

export function getSpoolFilePath(): string {
  return path.join(getAppDataDir(), 'spool.jsonl');
}

export function getPluginInstallDir(): string {
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', 'antigravity-catgirl-pet');
}

export function discoverAntigravitySources(): Array<{
  source: AgSource;
  path: string;
  exists: boolean;
}> {
  const geminiRoot = path.join(os.homedir(), '.gemini');
  const candidates: Array<{ source: AgSource; dir: string }> = [
    { source: 'app', dir: path.join(geminiRoot, 'antigravity') },
    { source: 'cli', dir: path.join(geminiRoot, 'antigravity-cli') },
    { source: 'ide', dir: path.join(geminiRoot, 'antigravity-ide') }
  ];

  return candidates.map(({ source, dir }) => ({
    source,
    path: dir,
    exists:
      fs.existsSync(path.join(dir, 'brain')) ||
      fs.existsSync(path.join(dir, 'conversation_summaries.db'))
  }));
}
