import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  BridgeDiagnostics,
  CardMainTab,
  ChatMessage,
  DashboardStats,
  HookEvent,
  ManualActionId,
  QuotaSnapshot,
  ResolvedSkin,
  StatusSnapshot
} from '@agpet/core';

export interface ScreenBoundsInfo {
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
}

export interface AgpetApi {
  getStatus: () => Promise<StatusSnapshot>;
  getQuota: () => Promise<QuotaSnapshot>;
  getStats: () => Promise<DashboardStats>;
  refreshStats: () => Promise<DashboardStats>;
  markRead: (conversationId: string) => Promise<StatusSnapshot>;
  markAllRead: () => Promise<StatusSnapshot>;
  getDiagnostics: () => Promise<BridgeDiagnostics>;
  getSkins: () => Promise<ResolvedSkin[]>;
  openSkinsFolder: () => Promise<{ ok: boolean }>;
  getSettings: () => Promise<AppSettings>;
  setSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  chatSend: (history: ChatMessage[]) => Promise<{ ok: boolean; reply?: string; error?: string }>;
  installPlugin: () => Promise<{
    ok: boolean;
    pluginPath: string;
    message: string;
    diagnostics: BridgeDiagnostics;
  }>;
  uninstallPlugin: () => Promise<{
    ok: boolean;
    pluginPath: string;
    message: string;
    diagnostics: BridgeDiagnostics;
  }>;
  simulateEvent: (event: Omit<HookEvent, 'ts'>) => Promise<StatusSnapshot>;
  runDemo: () => Promise<{ ok: boolean }>;
  focusAntigravity: (conversationId?: string) => Promise<{ ok: boolean }>;
  openPanel: (tab?: string) => Promise<{ ok: boolean }>;
  getScreenBounds: () => Promise<ScreenBoundsInfo | null>;
  exportProjectsCsv: () => Promise<{ ok: boolean; filePath?: string; canceled?: boolean }>;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  movePet: (dx: number, dy: number) => void;
  showPetContextMenu: () => void;
  quit: () => void;
  onStatusChanged: (callback: (snapshot: StatusSnapshot) => void) => () => void;
  onStatsUpdated: (callback: (stats: DashboardStats) => void) => () => void;
  onSettingsChanged: (callback: (settings: AppSettings) => void) => () => void;
  onPanelTab: (callback: (tab: string) => void) => () => void;
  onCardTab: (callback: (tab: CardMainTab) => void) => () => void;
  onManualAction: (callback: (action: ManualActionId) => void) => () => void;
  onPlaySound: (callback: (kind: 'done' | 'error') => void) => () => void;
}

const api: AgpetApi = {
  getStatus: () => ipcRenderer.invoke('agpet:get-status'),
  getQuota: () => ipcRenderer.invoke('agpet:get-quota'),
  getStats: () => ipcRenderer.invoke('agpet:get-stats'),
  refreshStats: () => ipcRenderer.invoke('agpet:refresh-stats'),
  markRead: (conversationId) => ipcRenderer.invoke('agpet:mark-read', conversationId),
  markAllRead: () => ipcRenderer.invoke('agpet:mark-all-read'),
  getDiagnostics: () => ipcRenderer.invoke('agpet:get-diagnostics'),
  getSkins: () => ipcRenderer.invoke('agpet:get-skins'),
  openSkinsFolder: () => ipcRenderer.invoke('agpet:open-skins-folder'),
  getSettings: () => ipcRenderer.invoke('agpet:get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('agpet:set-settings', patch),
  chatSend: (history) => ipcRenderer.invoke('agpet:chat-send', history),
  installPlugin: () => ipcRenderer.invoke('agpet:install-plugin'),
  uninstallPlugin: () => ipcRenderer.invoke('agpet:uninstall-plugin'),
  simulateEvent: (event) => ipcRenderer.invoke('agpet:simulate-event', event),
  runDemo: () => ipcRenderer.invoke('agpet:run-demo'),
  focusAntigravity: (conversationId) =>
    ipcRenderer.invoke('agpet:focus-antigravity', conversationId),
  openPanel: (tab) => ipcRenderer.invoke('agpet:open-panel', tab),
  getScreenBounds: () => ipcRenderer.invoke('agpet:get-screen-bounds'),
  exportProjectsCsv: () => ipcRenderer.invoke('agpet:export-projects-csv'),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('agpet:set-ignore-mouse', ignore),
  movePet: (dx, dy) => ipcRenderer.send('agpet:move-pet', dx, dy),
  showPetContextMenu: () => ipcRenderer.send('agpet:show-pet-context-menu'),
  quit: () => ipcRenderer.send('agpet:quit'),
  onStatusChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, snapshot: StatusSnapshot) => callback(snapshot);
    ipcRenderer.on('agpet:status-changed', listener);
    return () => ipcRenderer.removeListener('agpet:status-changed', listener);
  },
  onStatsUpdated: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, stats: DashboardStats) => callback(stats);
    ipcRenderer.on('agpet:stats-updated', listener);
    return () => ipcRenderer.removeListener('agpet:stats-updated', listener);
  },
  onSettingsChanged: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, settings: AppSettings) => callback(settings);
    ipcRenderer.on('agpet:settings-changed', listener);
    return () => ipcRenderer.removeListener('agpet:settings-changed', listener);
  },
  onPanelTab: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, tab: string) => callback(tab);
    ipcRenderer.on('agpet:panel-tab', listener);
    return () => ipcRenderer.removeListener('agpet:panel-tab', listener);
  },
  onCardTab: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, tab: CardMainTab) => callback(tab);
    ipcRenderer.on('agpet:card-tab', listener);
    return () => ipcRenderer.removeListener('agpet:card-tab', listener);
  },
  onManualAction: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, action: ManualActionId) => callback(action);
    ipcRenderer.on('agpet:manual-action', listener);
    return () => ipcRenderer.removeListener('agpet:manual-action', listener);
  },
  onPlaySound: (callback) => {
    const listener = (_e: Electron.IpcRendererEvent, kind: 'done' | 'error') => callback(kind);
    ipcRenderer.on('agpet:play-sound', listener);
    return () => ipcRenderer.removeListener('agpet:play-sound', listener);
  }
};

contextBridge.exposeInMainWorld('agpet', api);
