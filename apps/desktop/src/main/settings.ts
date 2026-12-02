import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_SETTINGS, type AppSettings } from '@agpet/core';
import { getAppDataDir } from './paths';

function getSettingsPath(): string {
  return path.join(getAppDataDir(), 'settings.json');
}

export class SettingsStore {
  private current: AppSettings = { ...DEFAULT_SETTINGS, chat: { ...DEFAULT_SETTINGS.chat } };

  constructor() {
    this.load();
  }

  load(): AppSettings {
    try {
      const p = getSettingsPath();
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Partial<AppSettings>;
        this.current = {
          ...DEFAULT_SETTINGS,
          ...raw,
          chat: {
            ...DEFAULT_SETTINGS.chat,
            ...(raw.chat ?? {})
          },
          customPrices: {
            ...DEFAULT_SETTINGS.customPrices,
            ...(raw.customPrices ?? {})
          }
        };
      }
    } catch {
      this.current = { ...DEFAULT_SETTINGS, chat: { ...DEFAULT_SETTINGS.chat } };
    }
    return this.current;
  }

  get(): AppSettings {
    return this.current;
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const prevAutoStart = this.current.autoStart;
    this.current = {
      ...this.current,
      ...patch,
      chat: patch.chat
        ? { ...this.current.chat, ...patch.chat }
        : this.current.chat,
      customPrices:
        patch.customPrices !== undefined
          ? Object.keys(patch.customPrices).length === 0
            ? {}
            : { ...this.current.customPrices, ...patch.customPrices }
          : this.current.customPrices
    };
    this.save();

    if (typeof patch.autoStart === 'boolean' && patch.autoStart !== prevAutoStart) {
      try {
        if (app.isPackaged) {
          app.setLoginItemSettings({ openAtLogin: patch.autoStart });
        }
      } catch {
        // ignore in dev mode
      }
    }

    return this.current;
  }

  private save(): void {
    try {
      fs.mkdirSync(getAppDataDir(), { recursive: true });
      const p = getSettingsPath();
      const tmp = `${p}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.current, null, 2), 'utf8');
      fs.renameSync(tmp, p);
    } catch {
      // ignore
    }
  }
}
