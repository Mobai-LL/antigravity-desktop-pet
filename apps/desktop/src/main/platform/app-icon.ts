import path from 'node:path';
import { app, nativeImage } from 'electron';

export function getAppIcon(): Electron.NativeImage {
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app-icon.png')
    : path.resolve(app.getAppPath(), '../../docs/assets/app-icon.png');
  return nativeImage.createFromPath(iconPath);
}
