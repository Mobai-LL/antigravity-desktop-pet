export type HookKind =
  | 'SessionStart'
  | 'PreInvocation'
  | 'PostInvocation'
  | 'PreToolUse'
  | 'PostToolUse'
  | 'Stop';

export type AgSource = 'app' | 'cli' | 'ide' | 'unknown';

export type ToolCategory =
  | 'write'
  | 'command'
  | 'read'
  | 'browse'
  | 'agent'
  | 'ask'
  | 'other';

export type SessionPhase =
  | 'idle'
  | 'thinking'
  | 'tool'
  | 'error'
  | 'done'
  | 'background';

export type PetAction =
  | 'idle'
  | 'sleep'
  | 'wave'
  | 'think'
  | 'typing'
  | 'terminal'
  | 'read'
  | 'browse'
  | 'summon'
  | 'wait'
  | 'panic'
  | 'cheer'
  | 'drag';

export type ManualActionId =
  | 'idle_alt'
  | 'idle_alt_2'
  | 'idle_alt_3'
  | 'cheer'
  | 'think'
  | 'typing'
  | 'terminal'
  | 'read'
  | 'sleep'
  | 'panic'
  | 'walk_left'
  | 'walk_right';

export type CardMainTab = 'status' | 'chat' | 'models' | 'settings';

export type ThemeId = 'lavender' | 'starlight' | 'sakura' | 'midnight';
export type CurrencyCode = 'CNY' | 'USD';
export type TimeRangeKey = '24h' | '7d' | '30d' | 'all';
export type LanguageCode = 'zh-CN' | 'en';
export type LeftMetricKey = 'cache' | 'daily' | 'weekly';
export type FullscreenYieldMode = 'off' | 'hide';

export interface SkinActionFrames {
  frames?: string[]; // relative paths inside skin folder
  video?: string; // relative path to transparent WebM/VP9 video
  fps?: number;
  loop?: boolean;
}

export interface SkinManifest {
  id: string;
  name: string;
  author?: string;
  version?: string;
  description?: string;
  license?: string;
  views: {
    front: string;
    back?: string;
    left?: string;
    right?: string;
  };
  actions?: Partial<Record<PetAction | 'walk_left' | 'walk_right' | 'peek_left' | 'peek_right', SkinActionFrames>>;
}

export interface ResolvedSkin {
  id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  builtin: boolean;
  dirPath: string;
  views: {
    front: string;
    back: string;
    left: string;
    right: string;
  };
  actions: Record<string, { frames: string[]; video?: string; fps: number; loop: boolean }>;
}

export interface ChatConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  ts: number;
}

export interface ToolInfo {
  name: string;
  category: ToolCategory;
  brief?: string;
}

export interface StopInfo {
  reason: string;
  fullyIdle: boolean;
}

export interface HookEvent {
  kind: HookKind;
  conversationId: string;
  source: AgSource;
  model?: string;
  workspace?: string;
  tool?: ToolInfo;
  error?: string;
  stop?: StopInfo;
  ts: number;
}

export interface SessionView {
  conversationId: string;
  title: string;
  subtitle?: string;
  source: AgSource;
  phase: SessionPhase;
  model?: string;
  workspace?: string;
  parentConversationId?: string;
  activeTool?: ToolInfo;
  lastError?: string;
  unreadDone: boolean;
  startedAt: number;
  updatedAt: number;
}

export interface PetMood {
  action: PetAction;
  phase: SessionPhase;
  bubbleText: string;
  unreadCount: number;
  activeCount: number;
  focusConversationId?: string;
  updatedAt: number;
}

export interface StatusSnapshot {
  sessions: SessionView[];
  mood: PetMood;
}

export interface ConversationMeta {
  conversationId: string;
  title: string;
  preview?: string;
  workspace?: string;
  source: AgSource;
  status: string;
  parentConversationId?: string;
  notFullyIdle: boolean;
  lastModifiedAt: number;
}

export interface ConversationFocusTarget {
  conversationId: string;
  source: AgSource;
  title?: string;
  workspace?: string;
}

export interface TranscriptResponseRecord {
  conversationId: string;
  stepIndex: number;
  createdAt: number;
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  toolNames: string[];
  source: AgSource;
}

export interface TranscriptLiveTail {
  conversationId: string;
  source: AgSource;
  stepIndex: number;
  stepType: string;
  status: string;
  model?: string;
  toolName?: string;
  toolBrief?: string;
  error?: string;
  ts: number;
}

export interface ModelPriceEntry {
  id: string;
  match: string;
  label: string;
  input: number;      // USD per 1M tokens
  cacheRead: number;  // USD per 1M tokens
  output: number;     // USD per 1M tokens
}

export type QuotaPeriod = '5h' | 'weekly';
export type QuotaGroup = 'gemini' | 'claudeGpt';

export interface QuotaWindow {
  remainingFraction: number;
  resetAt: number | null;
}

export type QuotaSnapshot = Record<QuotaGroup, Partial<Record<QuotaPeriod, QuotaWindow>>>;

export interface AppSettings {
  theme: ThemeId;
  language: LanguageCode;
  currency: CurrencyCode;
  exchangeRate: number; // 1 USD -> CNY
  dailyBudgetUsd: number;
  weeklyBudgetUsd: number;
  gemini5hBudgetUsd: number;
  geminiWeeklyBudgetUsd: number;
  claude5hBudgetUsd: number;
  claudeWeeklyBudgetUsd: number;
  orbWindow: QuotaPeriod;
  leftMetric: LeftMetricKey;
  showPet: boolean;
  petScale: number; // 0.7 ~ 1.35
  skinId: string;
  cardMode: 'capsule' | 'normal';
  autoCollapseSec: number; // 0 = disabled, otherwise seconds of idle before folding to capsule
  alwaysOnTop: boolean;
  fullscreenYield: FullscreenYieldMode;
  petWalkEnabled: boolean;
  edgeDockEnabled: boolean;
  soundEnabled: boolean;
  desktopNotify: boolean;
  dndEnabled: boolean;
  autoStart: boolean;
  autoDailyReport: boolean;
  lastDailyReportDate?: string;
  petPosition?: { x: number; y: number };
  chat: ChatConfig;
  customPrices: Record<string, { input: number; cacheRead: number; output: number }>;
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'lavender',
  language: 'zh-CN',
  currency: 'CNY',
  exchangeRate: 7.25,
  dailyBudgetUsd: 10,
  weeklyBudgetUsd: 50,
  gemini5hBudgetUsd: 5,
  geminiWeeklyBudgetUsd: 30,
  claude5hBudgetUsd: 5,
  claudeWeeklyBudgetUsd: 30,
  orbWindow: '5h',
  leftMetric: 'cache',
  showPet: true,
  petScale: 0.8,
  skinId: 'default',
  cardMode: 'normal',
  autoCollapseSec: 0,
  alwaysOnTop: true,
  fullscreenYield: 'hide',
  petWalkEnabled: false,
  edgeDockEnabled: false,
  soundEnabled: true,
  desktopNotify: false,
  dndEnabled: false,
  autoStart: false,
  autoDailyReport: false,
  chat: {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
    systemPrompt:
      '你是用户的桌面星空猫娘小助手，性格元气可爱、带一点小傲娇，句尾偶尔加“喵”，回答简洁实用。'
  },
  customPrices: {}
};

export interface TokenTotals {
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  responses: number;
  toolCalls: number;
  cacheHitRate: number; // 0..100
}

export interface SeriesBucket {
  key: string;
  label: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  responses: number;
  avgTokPerTurn: number;
  byModel: Record<string, { tokens: number; costUsd: number }>;
}

export interface ModelStatsItem {
  model: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  responses: number;
  sharePct: number;
}

export interface ProjectConversationItem {
  conversationId: string;
  title: string;
  totalTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
  responses: number;
  lastActiveAt: number;
}

export interface ProjectCostItem {
  workspace: string;
  displayName: string;
  totalTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  costUsd: number;
  conversationCount: number;
  responses: number;
  lastActiveAt: number;
  conversations: ProjectConversationItem[];
}

export interface ToolStatsItem {
  name: string;
  category: ToolCategory;
  count: number;
}

export interface DailyReportData {
  dateLabel: string;
  yesterday: TokenTotals & { conversations: number };
  allTime: TokenTotals & { conversations: number };
  peakHourLabel: string;
  peakHourTokens: number;
  topToolName: string;
  topModelName: string;
  hourly24: Array<{ hour: string; tokens: number; costUsd: number }>;
  bookEquivalents: Array<{ title: string; author: string; count: number }>;
  catgirlComment: string;
}

export interface ModelFamilyBudget {
  fiveHourUsd: number;
  fiveHourLimitUsd: number;
  fiveHourRemainingPct: number;
  fiveHourTokens: number;
  weeklyUsd: number;
  weeklyLimitUsd: number;
  weeklyRemainingPct: number;
  weeklyTokens: number;
  nextFiveHourResetLabel: string;
}

export interface DashboardStats {
  today: TokenTotals;
  allTime: TokenTotals & { conversations: number };
  realtime: {
    tokensPerSec: number;
    recentWindowSec: number;
    perSession: Array<{
      conversationId: string;
      title: string;
      tokensPerSec: number;
      todayTokens: number;
    }>;
  };
  budget: {
    dailyUsd: number;
    dailyLimitUsd: number;
    dailyRemainingPct: number;
    weeklyUsd: number;
    weeklyLimitUsd: number;
    weeklyRemainingPct: number;
    nextDailyResetLabel: string;
    nextWeeklyResetLabel: string;
    gemini: ModelFamilyBudget;
    claudeGpt: ModelFamilyBudget;
  };
  series: Record<TimeRangeKey, SeriesBucket[]>;
  models: ModelStatsItem[];
  projects: ProjectCostItem[];
  tools: ToolStatsItem[];
  dailyReport: DailyReportData;
  updatedAt: number;
}

export interface BridgeDiagnostics {
  port: number;
  bridgeFilePath: string;
  eventsReceived: number;
  lastEventAt?: number;
  lastEventKind?: HookKind;
  pluginInstalled: boolean;
  pluginPath: string;
  dbReadable: boolean;
  transcriptCount: number;
  totalResponsesIndexed: number;
  discoveredSources: Array<{
    source: AgSource;
    path: string;
    exists: boolean;
  }>;
}
