import fs from 'node:fs';
import path from 'node:path';
import { app, net, protocol, shell } from 'electron';
import { pathToFileURL } from 'node:url';
import type { ResolvedSkin, SkinManifest } from '@agpet/core';
import { getAppDataDir } from '../paths';

export function getUserSkinsDir(): string {
  const dir = path.join(getAppDataDir(), 'skins');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getBuiltinSkinsDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'skins');
  }
  return path.resolve(app.getAppPath(), '..', '..', 'skins');
}

export class SkinManager {
  private skins = new Map<string, ResolvedSkin>();

  refresh(): ResolvedSkin[] {
    this.skins.clear();
    const roots: Array<{ dir: string; builtin: boolean }> = [
      { dir: getBuiltinSkinsDir(), builtin: true }
    ];

    for (const root of roots) {
      if (!fs.existsSync(root.dir)) continue;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(root.dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const skinDir = path.join(root.dir, entry.name);
        const manifestPath = path.join(skinDir, 'skin.json');
        if (!fs.existsSync(manifestPath)) continue;

        try {
          const manifest = JSON.parse(
            fs.readFileSync(manifestPath, 'utf8')
          ) as SkinManifest;
          const id = (manifest.id || entry.name).trim();
          if (!id || !manifest.views?.front) continue;

          const toUrl = (rel?: string, fallbackRel?: string): string => {
            const target = rel || fallbackRel || manifest.views.front;
            const norm = target.replace(/\\/g, '/').replace(/^\/+/, '');
            return `agpet-skin://${encodeURIComponent(id)}/${norm}`;
          };

          const resolvedActions: ResolvedSkin['actions'] = {};
          if (manifest.actions) {
            for (const [actKey, actDef] of Object.entries(manifest.actions)) {
              if (!actDef) continue;
              const hasFrames = Array.isArray(actDef.frames) && actDef.frames.length > 0;
              const hasVideo = typeof actDef.video === 'string' && actDef.video.trim().length > 0;
              if (!hasFrames && !hasVideo) continue;
              resolvedActions[actKey] = {
                frames: hasFrames ? actDef.frames!.map((f) => toUrl(f)) : [],
                video: hasVideo ? toUrl(actDef.video) : undefined,
                fps: actDef.fps && actDef.fps > 0 ? actDef.fps : 12,
                loop: actDef.loop !== false
              };
            }
          }

          this.skins.set(id, {
            id,
            name: manifest.name || id,
            author: manifest.author || 'Unknown',
            version: manifest.version || '1.0.0',
            description: manifest.description || '',
            builtin: root.builtin,
            dirPath: skinDir,
            views: {
              front: toUrl(manifest.views.front),
              back: toUrl(manifest.views.back, manifest.views.front),
              left: toUrl(manifest.views.left, manifest.views.front),
              right: toUrl(manifest.views.right, manifest.views.front)
            },
            actions: resolvedActions
          });
        } catch {
          // skip malformed skin.json
        }
      }
    }

    return Array.from(this.skins.values());
  }

  list(): ResolvedSkin[] {
    if (this.skins.size === 0) {
      return this.refresh();
    }
    return Array.from(this.skins.values());
  }

  registerProtocol(): void {
    protocol.handle('agpet-skin', (request) => {
      try {
        const parsed = new URL(request.url);
        const skinId = decodeURIComponent(parsed.hostname);
        const relPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
        let skin = this.skins.get(skinId);
        if (!skin) {
          const lower = skinId.toLowerCase();
          for (const [k, v] of this.skins.entries()) {
            if (k.toLowerCase() === lower) {
              skin = v;
              break;
            }
          }
        }
        if (!skin) {
          return new Response('Skin not found', { status: 404 });
        }
        const fullPath = path.resolve(skin.dirPath, relPath);
        const skinRoot = path.resolve(skin.dirPath);
        // Prevent path traversal outside skin directory
        if (!fullPath.startsWith(skinRoot + path.sep) && fullPath !== skinRoot) {
          return new Response('Forbidden', { status: 403 });
        }
        if (!fs.existsSync(fullPath)) {
          return new Response('Not found', { status: 404 });
        }
        const range = request.headers.get('range');
        return net.fetch(pathToFileURL(fullPath).toString(), {
          headers: range ? { range } : undefined
        });
      } catch {
        return new Response('Bad request', { status: 400 });
      }
    });
  }

  openUserSkinsFolder(): void {
    void shell.openPath(getUserSkinsDir());
  }
}
