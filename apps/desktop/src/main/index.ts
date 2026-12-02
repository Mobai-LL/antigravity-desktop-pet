import fs from 'node:fs';
import {
  BrowserWindow,
  Menu,
  Notification,
  app,
  dialog,
  ipcMain,
  protocol,
  screen,
  type MenuItemConstructorOptions
} from 'electron';
import {
  StatusAggregator,
  exportProjectsCsv,
  type AppSettings,
  type BridgeDiagnostics,
  type ChatMessage,
  type DashboardStats,
  type HookEvent,
  type StatusSnapshot,
  type ThemeId
} from '@agpet/core';
import { BridgeServer } from './bridge/server';
import { sendChatCompletion } from './chat/service';
import { AntigravityDataCollector } from './ingest/transcript-collector';
import {
  installHookPlugin,
  isPluginInstalled,
  uninstallHookPlugin
} from './installer/plugin';
import { discoverAntigravitySources, getPluginInstallDir } from './paths';
import { focusAntigravityWindow } from './platform/focus';
import { FullscreenMonitor } from './platform/fullscreen';
import { createLocalQuotaReader } from './quota/local';
import { SettingsStore } from './settings';
import { SkinManager } from './skins/manager';
import { createAppTray, type TrayController } from './tray';
import {
  clampPetWindowPosition,
  createDataPanelWindow,
  createPetWindow,
  ensureWindowOnScreen,
  getDefaultPetPosition,
  getWindowDisplayBounds,
  setPetWindowPosition
} from './windows';

// Must be called before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'agpet-skin',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
]);

let petWindow: BrowserWindow | null = null;
let panelWindow: BrowserWindow | null = null;
let bridgeServer: BridgeServer | null = null;
let fullscreenMonitor: FullscreenMonitor | null = null;
let appTrayController: TrayController | null = null;

function formatLocalDate(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const settingsStore = new SettingsStore();
const aggregator = new StatusAggregator();
const collector = new AntigravityDataCollector();
const getQuota = createLocalQuotaReader();
const skinManager = new SkinManager();

let cachedStats: DashboardStats | null = null;
let broadcastTimer: NodeJS.Timeout | null = null;
let posSaveTimer: NodeJS.Timeout | null = null;
let ingestRunning = false;
let userHiddenViaTray = false;
let hiddenByFullscreen = false;
let checkedDailyReportToday = false;

function sendToAllWindows(channel: string, payload: unknown): void {
  for (const w of [petWindow, panelWindow]) {
    if (w && !w.isDestroyed()) {
      w.webContents.send(channel, payload);
    }
  }
}

function broadcastStatus(snapshot?: StatusSnapshot): void {
  const payload = snapshot ?? aggregator.getSnapshot();
  sendToAllWindows('agpet:status-changed', payload);
}

function broadcastStats(stats: DashboardStats): void {
  cachedStats = stats;
  sendToAllWindows('agpet:stats-updated', stats);
}

function broadcastSettings(settings: AppSettings): void {
  sendToAllWindows('agpet:settings-changed', settings);
}

function scheduleBroadcast(): void {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    broadcastStatus();
  }, 60);
}

function schedulePositionSave(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  if (posSaveTimer) clearTimeout(posSaveTimer);
  posSaveTimer = setTimeout(() => {
    posSaveTimer = null;
    if (!petWindow || petWindow.isDestroyed()) return;
    const [x, y] = petWindow.getPosition();
    settingsStore.update({ petPosition: { x, y } });
  }, 300);
}

function maybeNotify(title: string, body: string, kind: 'done' | 'error'): void {
  const s = settingsStore.get();
  if (s.dndEnabled) return;
  if (s.soundEnabled) {
    sendToAllWindows('agpet:play-sound', kind);
  }
  if (!s.desktopNotify) return;
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body, silent: true }).show();
    }
  } catch {
    // ignore
  }
}

function handleIncomingHook(event: HookEvent): void {
  const prevUnread = aggregator.getSnapshot().mood.unreadCount;
  const snap = aggregator.ingestHook(event);
  scheduleBroadcast();

  if (snap.mood.unreadCount > prevUnread) {
    const focus = snap.sessions.find((s) => s.conversationId === snap.mood.focusConversationId);
    maybeNotify(
      '星空猫娘 · 任务完成啦喵！',
      focus ? `「${focus.title}」已完成，点击查看~` : '你的 Antigravity 任务已完成',
      'done'
    );
  } else if (event.kind === 'PostToolUse' && event.error) {
    maybeNotify('星空猫娘 · 执行出错了喵', event.error.slice(0, 100), 'error');
  }

  if (event.kind === 'PostInvocation' || event.kind === 'Stop') {
    void refreshIngest();
  }
}

let pollTick = 0;

async function refreshIngest(includeDb = true, forceBroadcastStats = false): Promise<DashboardStats> {
  if (ingestRunning && cachedStats) return cachedStats;
  ingestRunning = true;
  try {
    const settings = settingsStore.get();
    const { stats, metas, tails, isInitialScan, changed } = await collector.refresh(
      settings,
      includeDb
    );
    const prevUnread = aggregator.getSnapshot().mood.unreadCount;
    let statusChanged = false;
    if (metas.length > 0) {
      statusChanged = aggregator.syncDbSessions(metas) || statusChanged;
    }
    for (const tail of tails) {
      statusChanged = aggregator.ingestTranscriptTail(tail, isInitialScan) || statusChanged;
    }
    if (statusChanged) {
      const nextSnap = aggregator.getSnapshot();
      broadcastStatus(nextSnap);
      if (!isInitialScan && nextSnap.mood.unreadCount > prevUnread) {
        maybeNotify('星空猫娘 · 任务完成啦喵！', nextSnap.mood.bubbleText, 'done');
      }
    }
    if (changed || !cachedStats || forceBroadcastStats) {
      broadcastStats(stats);
    }

    // Optional daily report auto-popup once per local day
    if (!checkedDailyReportToday) {
      checkedDailyReportToday = true;
      const todayStr = formatLocalDate();
      if (
        settings.autoDailyReport &&
        settings.lastDailyReportDate !== todayStr &&
        stats.dailyReport.yesterday.totalTokens > 0
      ) {
        settingsStore.update({ lastDailyReportDate: todayStr });
        openDataPanel('report');
      }
    }

    return stats;
  } finally {
    ingestRunning = false;
  }
}

function getDiagnostics(): BridgeDiagnostics {
  const info = bridgeServer?.getInfo() ?? {
    port: 0,
    bridgeFilePath: '',
    eventsReceived: 0
  };
  const col = collector.getInfo();
  return {
    port: info.port,
    bridgeFilePath: info.bridgeFilePath,
    eventsReceived: info.eventsReceived,
    lastEventAt: info.lastEventAt,
    lastEventKind: info.lastEventKind,
    pluginInstalled: isPluginInstalled(),
    pluginPath: getPluginInstallDir(),
    dbReadable: col.dbReadable,
    transcriptCount: col.transcriptCount,
    totalResponsesIndexed: col.totalResponsesIndexed,
    discoveredSources: discoverAntigravitySources()
  };
}

function openDataPanel(tab = 'overview'): void {
  if (panelWindow && !panelWindow.isDestroyed()) {
    panelWindow.show();
    panelWindow.focus();
    panelWindow.webContents.send('agpet:panel-tab', tab);
    return;
  }
  panelWindow = createDataPanelWindow(tab);
  panelWindow.on('closed', () => {
    panelWindow = null;
  });
}

function syncFullscreenMonitor(): void {
  const mode = settingsStore.get().fullscreenYield;
  if (mode === 'hide') {
    fullscreenMonitor?.start();
  } else {
    fullscreenMonitor?.stop();
  }
}

function runDemoSequence(): void {
  const convId = 'demo-' + Math.random().toString(16).slice(2, 6);
  const seq: Array<{ delay: number; event: Omit<HookEvent, 'ts'> }> = [
    {
      delay: 0,
      event: {
        kind: 'SessionStart',
        conversationId: convId,
        source: 'app',
        model: 'claude-opus-5-5-medium',
        workspace: 'D:\\AntigravityPet'
      }
    },
    {
      delay: 1600,
      event: {
        kind: 'PreInvocation',
        conversationId: convId,
        source: 'app',
        model: 'claude-opus-5-5-medium',
        workspace: 'D:\\AntigravityPet'
      }
    },
    {
      delay: 3200,
      event: {
        kind: 'PreToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'write_file', category: 'write', brief: 'BailongCard.tsx' }
      }
    },
    {
      delay: 5000,
      event: {
        kind: 'PreToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'run_command', category: 'command', brief: 'npm test' }
      }
    },
    {
      delay: 6800,
      event: {
        kind: 'PostToolUse',
        conversationId: convId,
        source: 'app',
        tool: { name: 'run_command', category: 'command', brief: 'npm test' },
        error: 'exit status 1 (演示报错)'
      }
    },
    {
      delay: 8800,
      event: {
        kind: 'Stop',
        conversationId: convId,
        source: 'app',
        stop: { reason: 'model_stop', fullyIdle: true }
      }
    }
  ];

  for (const item of seq) {
    setTimeout(() => {
      handleIncomingHook({ ...item.event, ts: Date.now() });
    }, item.delay);
  }
}

function applySettingsPatch(patch: Partial<AppSettings>): AppSettings {
  const updated = settingsStore.update(patch);
  if (typeof patch.alwaysOnTop === 'boolean') {
    if (petWindow && !petWindow.isDestroyed()) {
      petWindow.setAlwaysOnTop(patch.alwaysOnTop);
    }
    appTrayController?.setAlwaysOnTop(patch.alwaysOnTop);
  }
  if (patch.fullscreenYield !== undefined) {
    syncFullscreenMonitor();
  }
  if (
    (patch.cardMode !== undefined || patch.petScale !== undefined || patch.showPet !== undefined) &&
    petWindow &&
    !petWindow.isDestroyed()
  ) {
    ensureWindowOnScreen(petWindow, updated);
  }
  broadcastSettings(updated);
  const recomputed = collector.getStats(updated);
  broadcastStats(recomputed);
  return updated;
}

function sendManualAction(action: string): void {
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('agpet:manual-action', action);
  }
}

function openCardOnTab(tab: 'status' | 'chat' | 'models' | 'settings'): void {
  applySettingsPatch({ cardMode: 'normal' });
  if (petWindow && !petWindow.isDestroyed()) {
    petWindow.webContents.send('agpet:card-tab', tab);
  }
}

function focusConversation(conversationId?: string): Promise<boolean> {
  const target = aggregator.getConversationToFocus(conversationId);
  if (!target) return focusAntigravityWindow();
  const meta = collector.getConversationMeta(target.conversationId);
  return focusAntigravityWindow({
    ...target,
    title: meta?.title || target.title,
    workspace: meta?.workspace ?? target.workspace
  });
}

function showPetContextMenu(): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  const s = settingsStore.get();
  const isEn = s.language === 'en';
  const themes: Array<{ id: ThemeId; label: string }> = [
    { id: 'lavender', label: isEn ? 'Lavender' : '星云浅紫' },
    { id: 'starlight', label: isEn ? 'Starlight' : '星夜暗紫' },
    { id: 'sakura', label: isEn ? 'Sakura' : '樱花微粉' },
    { id: 'midnight', label: isEn ? 'Midnight' : '极夜炭黑' }
  ];
  const scales = [0.7, 0.8, 0.9, 1.0, 1.15];

  const template: MenuItemConstructorOptions[] = [
    {
      label: isEn ? 'Show Card Panel' : '展开卡片面板',
      type: 'checkbox',
      checked: s.cardMode === 'normal',
      click: () => {
        applySettingsPatch({ cardMode: s.cardMode === 'normal' ? 'capsule' : 'normal' });
      }
    },
    {
      label: isEn ? 'Chat with Catgirl...' : '和猫娘聊天...',
      click: () => openCardOnTab('chat')
    },
    {
      label: isEn ? 'Data Center' : '打开数据中心',
      submenu: [
        {
          label: isEn ? 'Overview Dashboard' : '总览仪表盘',
          click: () => openDataPanel('overview')
        },
        {
          label: isEn ? 'Yesterday Report' : '昨日日报',
          click: () => openDataPanel('report')
        },
        {
          label: isEn ? 'Models & Projects' : '模型与项目成本',
          click: () => openDataPanel('models')
        }
      ]
    },
    {
      label: isEn ? 'Idle Stroll' : '自主散步',
      type: 'checkbox',
      checked: s.petWalkEnabled,
      click: () => {
        applySettingsPatch({ petWalkEnabled: !s.petWalkEnabled });
      }
    },
    {
      label: isEn ? 'Desktop Actions' : '桌面操作',
      submenu: [
        {
          label: isEn ? 'Always on Top' : '窗口置顶',
          type: 'checkbox',
          checked: s.alwaysOnTop,
          click: () => applySettingsPatch({ alwaysOnTop: !s.alwaysOnTop })
        },
        {
          label: isEn ? 'Reset to Bottom-Right' : '回到屏幕右下角',
          click: () => {
            if (!petWindow || petWindow.isDestroyed()) return;
            const cur = settingsStore.get();
            const pos = getDefaultPetPosition(cur);
            setPetWindowPosition(petWindow, pos.x, pos.y);
            settingsStore.update({ petPosition: pos });
          }
        },
        {
          label: isEn ? 'Focus Antigravity' : '唤起 Antigravity',
          click: () => {
            menu.closePopup(petWindow ?? undefined);
            void focusConversation();
          }
        },
        { type: 'separator' },
        {
          label: isEn ? 'Theme' : '主题切换',
          submenu: themes.map((th) => ({
            label: th.label,
            type: 'radio',
            checked: s.theme === th.id,
            click: () => applySettingsPatch({ theme: th.id })
          }))
        },
        {
          label: isEn ? 'Pet Scale' : '快捷缩放',
          submenu: scales.map((sc) => ({
            label: `${Math.round(sc * 100)}%`,
            type: 'radio',
            checked: Math.abs(s.petScale - sc) < 0.01,
            click: () => applySettingsPatch({ petScale: sc })
          }))
        }
      ]
    },
    {
      label: isEn ? 'Manual Actions' : '手动动作',
      submenu: [
        { label: isEn ? 'Stretch' : '伸懒腰', click: () => sendManualAction('idle_alt') },
        { label: isEn ? 'Play with Star' : '捧小星星', click: () => sendManualAction('idle_alt_2') },
        { label: isEn ? 'Wave Hello' : '招手打招呼', click: () => sendManualAction('idle_alt_3') },
        { type: 'separator' },
        { label: isEn ? 'Cheer' : '开心欢呼', click: () => sendManualAction('cheer') },
        { label: isEn ? 'Think' : '认真思考', click: () => sendManualAction('think') },
        { label: isEn ? 'Typing Code' : '敲代码', click: () => sendManualAction('typing') },
        { label: isEn ? 'Run Terminal' : '跑终端', click: () => sendManualAction('terminal') },
        { label: isEn ? 'Read Docs' : '查资料', click: () => sendManualAction('read') },
        { label: isEn ? 'Take a Nap' : '打盹睡觉', click: () => sendManualAction('sleep') },
        { label: isEn ? 'Panic' : '惊慌失措', click: () => sendManualAction('panic') },
        { type: 'separator' },
        { label: isEn ? 'Walk Left' : '向左走一圈', click: () => sendManualAction('walk_left') },
        { label: isEn ? 'Walk Right' : '向右走一圈', click: () => sendManualAction('walk_right') }
      ]
    },
    { type: 'separator' },
    {
      label: isEn ? 'Pet Settings...' : '桌宠设置...',
      click: () => openCardOnTab('settings')
    },
    {
      label: isEn ? 'Hide to Tray' : '隐藏到系统托盘',
      click: () => {
        if (!petWindow || petWindow.isDestroyed()) return;
        userHiddenViaTray = true;
        petWindow.hide();
      }
    },
    {
      label: isEn ? 'Quit' : '退出桌宠',
      click: () => app.quit()
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  menu.popup({
    window: petWindow,
    callback: () => {
      // Prevent transparent window from capturing desktop clicks if user dismissed menu outside pet
      if (petWindow && !petWindow.isDestroyed() && petWindow.isVisible()) {
        petWindow.setIgnoreMouseEvents(true, { forward: true });
      }
    }
  });
}

function registerIpc(): void {
  ipcMain.handle('agpet:get-status', () => aggregator.getSnapshot());
  ipcMain.handle('agpet:get-quota', getQuota);
  ipcMain.handle('agpet:get-stats', async () => {
    if (cachedStats) return cachedStats;
    return refreshIngest();
  });
  ipcMain.handle('agpet:refresh-stats', async () => refreshIngest());

  ipcMain.handle('agpet:mark-read', (_e, conversationId: string) => {
    const snap = aggregator.markRead(conversationId);
    broadcastStatus(snap);
    return snap;
  });

  ipcMain.handle('agpet:mark-all-read', () => {
    const snap = aggregator.markAllRead();
    broadcastStatus(snap);
    return snap;
  });

  ipcMain.handle('agpet:get-diagnostics', () => getDiagnostics());
  ipcMain.handle('agpet:get-skins', () => skinManager.refresh());
  ipcMain.handle('agpet:open-skins-folder', () => {
    skinManager.openUserSkinsFolder();
    return { ok: true };
  });

  ipcMain.handle('agpet:get-settings', () => settingsStore.get());
  ipcMain.handle('agpet:set-settings', (_e, patch: Partial<AppSettings>) => {
    return applySettingsPatch(patch);
  });

  ipcMain.handle('agpet:chat-send', async (_e, history: ChatMessage[]) => {
    return sendChatCompletion(settingsStore.get().chat, history);
  });

  ipcMain.handle('agpet:install-plugin', () => {
    const result = installHookPlugin();
    return { ...result, diagnostics: getDiagnostics() };
  });

  ipcMain.handle('agpet:uninstall-plugin', () => {
    const result = uninstallHookPlugin();
    return { ...result, diagnostics: getDiagnostics() };
  });

  ipcMain.handle('agpet:simulate-event', (_e, event: Omit<HookEvent, 'ts'>) => {
    handleIncomingHook({ ...event, ts: Date.now() });
    return aggregator.getSnapshot();
  });

  ipcMain.handle('agpet:run-demo', () => {
    runDemoSequence();
    return { ok: true };
  });

  ipcMain.handle('agpet:focus-antigravity', async (_e, conversationId?: string) => {
    const ok = await focusConversation(conversationId);
    if (ok && conversationId) {
      const snap = aggregator.markRead(conversationId);
      broadcastStatus(snap);
    }
    return { ok };
  });

  ipcMain.handle('agpet:open-panel', (_e, tab?: string) => {
    openDataPanel(tab || 'overview');
    return { ok: true };
  });

  ipcMain.handle('agpet:get-screen-bounds', () => {
    if (!petWindow || petWindow.isDestroyed()) return null;
    return getWindowDisplayBounds(petWindow, settingsStore.get());
  });

  ipcMain.handle('agpet:export-projects-csv', async () => {
    const settings = settingsStore.get();
    const stats = cachedStats ?? (await refreshIngest());
    const csv = exportProjectsCsv(stats.projects, settings.currency, settings.exchangeRate);
    const target = await dialog.showSaveDialog({
      title: '导出项目成本 CSV',
      defaultPath: `antigravity-project-costs-${formatLocalDate()}.csv`,
      filters: [{ name: 'CSV 文件', extensions: ['csv'] }]
    });
    if (target.canceled || !target.filePath) {
      return { ok: false, canceled: true };
    }
    fs.writeFileSync(target.filePath, csv, 'utf8');
    return { ok: true, filePath: target.filePath };
  });

  ipcMain.on('agpet:set-ignore-mouse', (_e, ignore: boolean) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    if (ignore) {
      petWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      petWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('agpet:move-pet', (_e, dx: number, dy: number) => {
    if (!petWindow || petWindow.isDestroyed()) return;
    const bounds = petWindow.getBounds();
    const next = clampPetWindowPosition(bounds.x + dx, bounds.y + dy, settingsStore.get());
    if (next.x !== bounds.x || next.y !== bounds.y) {
      setPetWindowPosition(petWindow, next.x, next.y);
      schedulePositionSave();
    }
  });

  ipcMain.on('agpet:show-pet-context-menu', () => {
    showPetContextMenu();
  });

  ipcMain.on('agpet:quit', () => {
    app.quit();
  });
}

const gotLock = app.requestSingleInstanceLock();
const watchInstalledApp = app.isPackaged && process.platform === 'win32';
if (!gotLock || (watchInstalledApp && process.argv.includes('--antigravity-auto-quit'))) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (watchInstalledApp && argv.includes('--antigravity-auto-quit')) {
      app.quit();
      return;
    }
    if (watchInstalledApp && argv.includes('--antigravity-auto-launch')) return;
    if (petWindow) {
      if (!petWindow.isVisible()) petWindow.show();
      petWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    skinManager.refresh();
    skinManager.registerProtocol();

    bridgeServer = new BridgeServer(handleIncomingHook, watchInstalledApp ? () => app.quit() : undefined);
    await bridgeServer.start();
    const info = bridgeServer.getInfo();
    console.log(`[agpet] HTTP bridge listening at http://127.0.0.1:${info.port}`);

    registerIpc();
    const initialSettings = settingsStore.get();
    const window = createPetWindow(initialSettings.alwaysOnTop, initialSettings);
    petWindow = window;
    let petReadyToShow = false;
    const showPetWhenReady = () => {
      if (petReadyToShow && !userHiddenViaTray && !hiddenByFullscreen && !window.isDestroyed() && !window.isVisible()) {
        window.showInactive();
      }
    };
    window.once('ready-to-show', () => {
      petReadyToShow = true;
      showPetWhenReady();
    });

    // Multi-monitor safety: pull pet back on-screen if display layout changes
    const handleDisplayChange = () => {
      if (!petWindow || petWindow.isDestroyed()) return;
      const safe = ensureWindowOnScreen(petWindow, settingsStore.get());
      settingsStore.update({ petPosition: safe });
    };
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-metrics-changed', handleDisplayChange);

    // Fullscreen game/video auto-yield
    fullscreenMonitor = new FullscreenMonitor((isFs) => {
      if (window.isDestroyed()) return;
      if (isFs) {
        hiddenByFullscreen = !userHiddenViaTray;
        if (window.isVisible()) window.hide();
      } else if (hiddenByFullscreen) {
        hiddenByFullscreen = false;
        showPetWhenReady();
      }
    });
    syncFullscreenMonitor();

    // Wait for initial DB/transcript ingest (populates parentMap) before replaying offline spool
    void refreshIngest().then(() => {
      bridgeServer?.replaySpool();
    });

    appTrayController = createAppTray(
      {
        toggleVisible: () => {
          if (!petWindow) return false;
          if (petWindow.isVisible()) {
            userHiddenViaTray = true;
            petWindow.hide();
            return false;
          }
          userHiddenViaTray = false;
          hiddenByFullscreen = false;
          petWindow.show();
          return true;
        },
        toggleAlwaysOnTop: () => {
          const next = !settingsStore.get().alwaysOnTop;
          settingsStore.update({ alwaysOnTop: next });
          petWindow?.setAlwaysOnTop(next);
          broadcastSettings(settingsStore.get());
          return next;
        },
        resetPosition: () => {
          if (!petWindow) return;
          const pos = getDefaultPetPosition(settingsStore.get());
          setPetWindowPosition(petWindow, pos.x, pos.y);
          settingsStore.update({ petPosition: pos });
          userHiddenViaTray = false;
          petWindow.show();
        },
        openPanel: () => openDataPanel('overview'),
        openDailyReport: () => openDataPanel('report'),
        quit: () => app.quit()
      },
      initialSettings.alwaysOnTop
    );

    setInterval(() => {
      pollTick += 1;
      void refreshIngest(true, pollTick % 4 === 0);
    }, 750);

    setInterval(() => {
      if (aggregator.sweepStale()) {
        broadcastStatus();
      }
    }, 5_000);
  });

  app.on('before-quit', () => {
    hiddenByFullscreen = false;
    fullscreenMonitor?.stop();
    bridgeServer?.stop();
  });

  app.on('window-all-closed', () => {
    // Keep running in tray
  });
}
