import path from 'node:path';
import { BrowserWindow, screen } from 'electron';
import type { AppSettings } from '@agpet/core';
import { getAppIcon } from './platform/app-icon';

export const PET_WINDOW_WIDTH = 648;
export const PET_WINDOW_HEIGHT = 588;

export interface VisibleContentBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Computes the tight bounding box of visible UI content inside the transparent
 * 648x588 pet window so edge clamping aligns flush with the screen edges and
 * Windows taskbar (never letting the capsule, orbs, catgirl, or bottom pill cross).
 */
export function getVisiblePetBox(
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): VisibleContentBox {
  const showPet = settings?.showPet ?? true;
  const scale = settings?.petScale ?? 0.8;
  const isExpanded = (settings?.cardMode ?? 'capsule') === 'normal';

  if (!showPet) {
    const right = PET_WINDOW_WIDTH - 10;
    const bottom = PET_WINDOW_HEIGHT - 10;
    const left = isExpanded ? Math.max(0, right - 352) : Math.max(0, right - 260);
    const top = isExpanded ? Math.max(0, bottom - 454) : Math.max(0, bottom - 46);
    return { left, top, right, bottom };
  }

  const petColW = 244;
  const petCenterX = PET_WINDOW_WIDTH - 8 - petColW / 2; // 518
  // Visual half-width covers capsule (~108px) & character/orbs with safe margin
  const petHalfW = Math.max(114, Math.round(112 * scale));
  const right = Math.min(PET_WINDOW_WIDTH - 4, Math.round(petCenterX + petHalfW));
  const bottom = PET_WINDOW_HEIGHT - 4;

  // Bottom pill (28px) + scaled video body (224*scale + 8) + overhead capsule (40px)
  const petVisHeight = Math.round(80 + 224 * scale);
  const visHeight = isExpanded ? Math.max(petVisHeight, 456) : petVisHeight;
  const top = Math.max(0, bottom - visHeight);

  let left = Math.max(0, Math.round(petCenterX - petHalfW));
  if (isExpanded) {
    const cardRightPx = Math.round(petColW / 2 + 8 + 57 * scale + 28);
    const cardLeft = PET_WINDOW_WIDTH - cardRightPx - 352;
    left = Math.max(0, Math.min(left, cardLeft));
  }

  return { left, top, right, bottom };
}

/**
 * Clamps (x, y) so the visible pet/card content never crosses the screen's
 * top, bottom (above Windows taskbar), left, or right boundaries.
 */
export function clampPetWindowPosition(
  x: number,
  y: number,
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): { x: number; y: number } {
  const box = getVisiblePetBox(settings);
  const centerX = Math.round(x + (box.left + box.right) / 2);
  const centerY = Math.round(y + (box.top + box.bottom) / 2);

  const displays = screen.getAllDisplays();
  const display = screen.getDisplayNearestPoint({ x: centerX, y: centerY });
  const wa = display.workArea;

  // Allow crossing inner seams between adjacent monitors while hard-stopping on outer edges
  const hasLeftNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.x + d.workArea.width <= wa.x + 4 &&
      d.workArea.x + d.workArea.width >= wa.x - 40 &&
      d.workArea.y < wa.y + wa.height &&
      d.workArea.y + d.workArea.height > wa.y
  );
  const hasRightNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.x >= wa.x + wa.width - 4 &&
      d.workArea.x <= wa.x + wa.width + 40 &&
      d.workArea.y < wa.y + wa.height &&
      d.workArea.y + d.workArea.height > wa.y
  );
  const hasTopNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.y + d.workArea.height <= wa.y + 4 &&
      d.workArea.y + d.workArea.height >= wa.y - 40 &&
      d.workArea.x < wa.x + wa.width &&
      d.workArea.x + d.workArea.width > wa.x
  );
  const hasBottomNeighbor = displays.some(
    (d) =>
      d.id !== display.id &&
      d.workArea.y >= wa.y + wa.height - 4 &&
      d.workArea.y <= wa.y + wa.height + 40 &&
      d.workArea.x < wa.x + wa.width &&
      d.workArea.x + d.workArea.width > wa.x
  );

  const minX = wa.x - box.left;
  const maxX = wa.x + wa.width - box.right;
  const minY = wa.y - box.top;
  const maxY = wa.y + wa.height - box.bottom;

  let clampedX = x;
  if (!hasLeftNeighbor && clampedX < minX) clampedX = minX;
  if (!hasRightNeighbor && clampedX > maxX) clampedX = maxX;

  let clampedY = y;
  if (!hasTopNeighbor && clampedY < minY) clampedY = minY;
  if (!hasBottomNeighbor && clampedY > maxY) clampedY = maxY;

  return { x: Math.round(clampedX), y: Math.round(clampedY) };
}

export function getDefaultPetPosition(
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): { x: number; y: number } {
  const { workArea } = screen.getPrimaryDisplay();
  const box = getVisiblePetBox(settings);
  return clampPetWindowPosition(
    workArea.x + workArea.width - box.right - 12,
    workArea.y + workArea.height - box.bottom - 4,
    settings
  );
}

/**
 * Ensures saved coordinates fall strictly inside a connected display's work area.
 */
export function resolveSafePetPosition(
  saved?: { x: number; y: number },
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): { x: number; y: number } {
  if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) {
    return getDefaultPetPosition(settings);
  }
  return clampPetWindowPosition(saved.x, saved.y, settings);
}

/**
 * Moves the pet window using setBounds (NOT setPosition) to work around the
 * Windows fractional-DPI Electron bug where repeated setPosition() calls
 * silently inflate width/height by +1px per tick!
 */
export function setPetWindowPosition(win: BrowserWindow, x: number, y: number): void {
  win.setBounds(
    {
      x: Math.round(x),
      y: Math.round(y),
      width: PET_WINDOW_WIDTH,
      height: PET_WINDOW_HEIGHT
    },
    false
  );
}

export function ensureWindowOnScreen(
  win: BrowserWindow,
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): { x: number; y: number } {
  const bounds = win.getBounds();
  const safe = clampPetWindowPosition(bounds.x, bounds.y, settings);
  if (
    safe.x !== bounds.x ||
    safe.y !== bounds.y ||
    bounds.width !== PET_WINDOW_WIDTH ||
    bounds.height !== PET_WINDOW_HEIGHT
  ) {
    setPetWindowPosition(win, safe.x, safe.y);
  }
  return safe;
}

export function getWindowDisplayBounds(
  win: BrowserWindow,
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): {
  winX: number;
  winY: number;
  winW: number;
  winH: number;
  workX: number;
  workY: number;
  workW: number;
  workH: number;
  visLeft: number;
  visRight: number;
} {
  const [winX, winY] = win.getPosition();
  const [winW, winH] = win.getSize();
  const box = getVisiblePetBox(settings);
  const display = screen.getDisplayNearestPoint({
    x: Math.round(winX + (box.left + box.right) / 2),
    y: Math.round(winY + (box.top + box.bottom) / 2)
  });
  const wa = display.workArea;
  return {
    winX,
    winY,
    winW,
    winH,
    workX: wa.x,
    workY: wa.y,
    workW: wa.width,
    workH: wa.height,
    visLeft: winX + box.left,
    visRight: winX + box.right
  };
}

function loadRendererRoute(win: BrowserWindow, hash: string): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#/${hash}`);
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'), { hash: `/${hash}` });
  }
}

export function createPetWindow(
  alwaysOnTop = true,
  settings?: Pick<AppSettings, 'showPet' | 'petScale' | 'cardMode'>
): BrowserWindow {
  // Always launch anchored cleanly at the primary display's bottom-right corner above the taskbar
  const pos = getDefaultPetPosition(settings);

  const win = new BrowserWindow({
    width: PET_WINDOW_WIDTH,
    height: PET_WINDOW_HEIGHT,
    icon: getAppIcon(),
    x: pos.x,
    y: pos.y,
    show: false,
    transparent: true,
    frame: false,
    alwaysOnTop,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.setIgnoreMouseEvents(true, { forward: true });
  loadRendererRoute(win, 'pet');
  return win;
}

export function createDataPanelWindow(initialTab = 'overview'): BrowserWindow {
  const win = new BrowserWindow({
    width: 1040,
    height: 720,
    icon: getAppIcon(),
    minWidth: 820,
    minHeight: 560,
    title: 'Antigravity 星空猫娘 · 数据中心',
    autoHideMenuBar: true,
    backgroundColor: '#F5F2FB',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  loadRendererRoute(win, `panel?tab=${encodeURIComponent(initialTab)}`);
  return win;
}
