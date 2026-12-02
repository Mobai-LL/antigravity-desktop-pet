import { useEffect, useRef, useState } from 'react';
import {
  formatCurrency,
  formatTokens,
  type AppSettings,
  type BridgeDiagnostics,
  type ChatMessage,
  type DashboardStats,
  type LeftMetricKey,
  type SessionView,
  type StatusSnapshot,
  type ThemeId,
  type TimeRangeKey
} from '@agpet/core';
import {
  BarChart2,
  CheckCircle2,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  Info,
  Move,
  Newspaper,
  Pin,
  Play,
  Plug,
  RefreshCw,
  Send,
  Trash2,
  Unplug,
  Volume2
} from 'lucide-react';
import { getTranslations } from '../i18n';
import { playPetSound } from '../lib/sound';
import { THEMES, type ThemePalette } from '../styles/themes';
import { RollingNumber } from './RollingNumber';
import { TokenTrendChart } from './TokenTrendChart';

interface BailongCardProps {
  snapshot: StatusSnapshot;
  stats: DashboardStats | null;
  settings: AppSettings;
  theme: ThemePalette;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRefresh: () => void;
  onCollapse: () => void;
  onDragStart: (e: React.MouseEvent) => void;
  onFocusSession: (conversationId: string) => void;
  onMarkRead: (conversationId: string) => void;
  onOpenPanel: (tab?: string) => void;
  onRunDemo: () => void;
  requestedTab?: { tab: MainTab; seq: number } | null;
}

type MainTab = 'status' | 'chat' | 'models' | 'settings';
type DetailSubTab = 'budget' | 'tokens' | 'projects';

const PHASE_BADGE: Record<
  SessionView['phase'],
  { zh: string; en: string; color: string; bg: string }
> = {
  thinking: { zh: '思考中', en: 'Thinking', color: '#6B5BD6', bg: 'rgba(107, 91, 214, 0.14)' },
  tool: { zh: '执行中', en: 'Running', color: '#4A367A', bg: 'rgba(139, 92, 246, 0.16)' },
  error: { zh: '报错', en: 'Error', color: '#E11D48', bg: 'rgba(244, 63, 94, 0.16)' },
  done: { zh: '已完成', en: 'Done', color: '#059669', bg: 'rgba(16, 185, 129, 0.16)' },
  background: { zh: '后台中', en: 'Bg', color: '#7C3AED', bg: 'rgba(124, 58, 237, 0.14)' },
  idle: { zh: '空闲', en: 'Idle', color: '#64748B', bg: 'rgba(100, 116, 139, 0.14)' }
};

export function BailongCard({
  snapshot,
  stats,
  settings,
  theme,
  onUpdateSettings,
  onRefresh,
  onCollapse,
  onDragStart,
  onFocusSession,
  onMarkRead,
  onOpenPanel,
  onRunDemo,
  requestedTab = null
}: BailongCardProps) {
  const t = getTranslations(settings.language);
  const [mainTab, setMainTab] = useState<MainTab>('status');
  const [detailTab, setDetailTab] = useState<DetailSubTab>('budget');

  useEffect(() => {
    if (requestedTab) {
      setMainTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [range, setRange] = useState<TimeRangeKey>('24h');
  const [showInfo, setShowInfo] = useState(false);
  const [showRealtimePop, setShowRealtimePop] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [diag, setDiag] = useState<BridgeDiagnostics | null>(null);
  const [pluginTip, setPluginTip] = useState('');

  // Chat state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mainTab === 'settings') {
      window.agpet.getDiagnostics().then(setDiag).catch(() => {});
    }
  }, [mainTab]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, chatSending]);

  const handleRefreshClick = () => {
    setRefreshing(true);
    onRefresh();
    setTimeout(() => setRefreshing(false), 550);
  };

  const handleTogglePlugin = async () => {
    const res = diag?.pluginInstalled
      ? await window.agpet.uninstallPlugin()
      : await window.agpet.installPlugin();
    setDiag(res.diagnostics);
    setPluginTip(res.message);
  };

  const sendChatText = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || chatSending) return;
    const nextHistory: ChatMessage[] = [
      ...chatHistory,
      { role: 'user', content: text, ts: Date.now() }
    ];
    setChatHistory(nextHistory);
    setChatInput('');
    setChatError('');
    setChatSending(true);
    try {
      const res = await window.agpet.chatSend(nextHistory);
      if (res.ok && res.reply) {
        setChatHistory((prev) => [
          ...prev,
          { role: 'assistant', content: res.reply!, ts: Date.now() }
        ]);
      } else {
        setChatError(res.error || '发送失败');
      }
    } finally {
      setChatSending(false);
    }
  };

  const activeCount = snapshot.mood.activeCount;
  const visibleSessions = snapshot.sessions.slice(0, 2);

  // Synced with CapsuleBar via settings.leftMetric
  const leftCardData = (() => {
    if (!stats) {
      return { title: t.metrics.cacheTitle, pct: 0, sub: '…' };
    }
    if (settings.leftMetric === 'weekly') {
      return {
        title: t.metrics.weeklyTitle,
        pct: stats.budget.weeklyRemainingPct,
        sub: stats.budget.nextWeeklyResetLabel
      };
    }
    if (settings.leftMetric === 'daily') {
      return {
        title: t.metrics.dailyTitle,
        pct: stats.budget.dailyRemainingPct,
        sub: stats.budget.nextDailyResetLabel
      };
    }
    return {
      title: t.metrics.cacheTitle,
      pct: Math.round(stats.today.cacheHitRate),
      sub: t.metrics.totalCache(stats.allTime.cacheHitRate)
    };
  })();

  const cycleLeftMetric = () => {
    const order: LeftMetricKey[] = ['cache', 'daily', 'weekly'];
    const next = order[(order.indexOf(settings.leftMetric) + 1) % order.length];
    onUpdateSettings({ leftMetric: next });
  };

  const cycleRange = () => {
    setRange((r) => (r === '24h' ? '7d' : r === '7d' ? '30d' : '24h'));
  };

  return (
    <div
      className="flex w-[348px] flex-col rounded-[22px] border p-3.5 shadow-[0_18px_46px_rgba(24,16,48,0.22)] backdrop-blur-2xl transition-colors duration-200"
      style={{
        backgroundColor: theme.cardBg,
        borderColor: theme.cardBorder,
        color: theme.textPrimary
      }}
    >
      {/* Top Bar */}
      <div className="mb-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="relative inline-flex h-4 w-4 items-center justify-center">
            <span className="absolute left-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#6B5BD6]" />
            <span className="absolute bottom-0.5 left-0 h-1.5 w-1.5 rounded-full bg-[#38BDF8]" />
            <span className="absolute bottom-0.5 right-0 h-1.5 w-1.5 rounded-full bg-[#EC4899]" />
          </span>
          <span className="text-[13px] font-semibold tracking-tight">Antigravity</span>
          <span
            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-md px-1 text-[11px] font-semibold tabular-nums"
            style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
          >
            {activeCount > 0 ? activeCount : stats?.allTime.conversations ?? 0}
          </span>
        </div>

        <div className="flex items-center gap-0.5" style={{ color: theme.textSecondary }}>
          <button
            type="button"
            onClick={handleRefreshClick}
            title={settings.language === 'en' ? 'Refresh local logs' : '刷新本机数据'}
            className="rounded-lg p-1.5 hover:bg-black/5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onOpenPanel('report')}
            title={t.panel.report}
            className="rounded-lg p-1.5 hover:bg-black/5"
          >
            <Newspaper className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenPanel('overview')}
            title={t.panel.overview}
            className="rounded-lg p-1.5 hover:bg-black/5"
          >
            <BarChart2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onCollapse}
            title={settings.language === 'en' ? 'Collapse to capsule' : '收起为小胶囊'}
            className="rounded-lg p-1.5 hover:bg-black/5"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Segmented Tabs (4 tabs: 状态 / 聊天 / 模型 / 设置) + Pin + Drag */}
      <div className="mb-3 flex items-center gap-1.5">
        <div
          className="grid flex-1 grid-cols-4 rounded-xl p-0.5 text-[11px] font-medium"
          style={{ backgroundColor: theme.pillBg }}
        >
          {(
            [
              { id: 'status', label: t.tabs.status },
              { id: 'chat', label: t.tabs.chat },
              { id: 'models', label: t.tabs.models },
              { id: 'settings', label: t.tabs.settings }
            ] as const
          ).map((tab) => {
            const active = mainTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMainTab(tab.id)}
                className="rounded-[9px] py-1 transition-all"
                style={{
                  backgroundColor: active ? theme.pillActiveBg : 'transparent',
                  color: active ? theme.pillActiveText : theme.textSecondary,
                  fontWeight: active ? 600 : 500
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onUpdateSettings({ alwaysOnTop: !settings.alwaysOnTop })}
          title={settings.alwaysOnTop ? '已置顶' : '窗口置顶'}
          className="flex h-7 w-7 items-center justify-center rounded-xl transition-colors"
          style={{
            backgroundColor: settings.alwaysOnTop ? theme.pillActiveBg : theme.pillBg,
            color: settings.alwaysOnTop ? theme.pillActiveText : theme.textMuted
          }}
        >
          <Pin className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={onDragStart}
          title={settings.language === 'en' ? 'Drag to move' : '按住拖动'}
          className="flex h-7 w-7 cursor-grab items-center justify-center rounded-xl active:cursor-grabbing"
          style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
        >
          <Move className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* TAB 1: STATUS */}
      {mainTab === 'status' && (
        <div className="flex flex-col">
          <div className="mb-1.5 flex items-center justify-between text-[12px]">
            <span className="font-semibold">{t.currentTasks}</span>
            <span
              className="flex items-center gap-1.5 text-[11px]"
              style={{ color: theme.textSecondary }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{
                  backgroundColor:
                    snapshot.mood.phase === 'error'
                      ? '#F43F5E'
                      : activeCount > 0
                        ? '#10B981'
                        : '#94A3B8'
                }}
              />
              {activeCount > 0
                ? t.inProgress(activeCount)
                : snapshot.mood.unreadCount > 0
                  ? t.completedCount(snapshot.mood.unreadCount)
                  : t.idleNow}
            </span>
          </div>

          {/* Task Rows */}
          <div className="mb-2.5 divide-y" style={{ borderColor: theme.divider }}>
            {visibleSessions.length === 0 ? (
              <div
                className="flex items-center justify-between py-2 text-[11px]"
                style={{ color: theme.textMuted }}
              >
                <span>{t.noTaskHint}</span>
                <button
                  type="button"
                  onClick={onRunDemo}
                  className="shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
                >
                  {t.demoBtn}
                </button>
              </div>
            ) : (
              visibleSessions.map((s) => {
                const badge = PHASE_BADGE[s.phase];
                const sub = s.lastError
                  ? s.lastError
                  : s.activeTool
                    ? `${s.activeTool.name}${s.activeTool.brief ? ` · ${s.activeTool.brief}` : ''}`
                    : s.subtitle || (s.model ? `${s.model}` : 'Antigravity');

                return (
                  <div
                    key={s.conversationId}
                    className="group flex items-center justify-between gap-2 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => onFocusSession(s.conversationId)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="truncate text-[13px] font-semibold group-hover:underline">
                        {s.title}
                      </div>
                      <div
                        className="mt-0.5 truncate text-[11px]"
                        style={{ color: s.lastError ? '#E11D48' : theme.textSecondary }}
                      >
                        {sub}
                      </div>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <span
                        className="rounded-md px-2 py-0.5 text-[11px] font-medium"
                        style={{ backgroundColor: badge.bg, color: badge.color }}
                      >
                        {settings.language === 'en' ? badge.en : badge.zh}
                      </span>
                      {(s.unreadDone || s.phase === 'error') && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(s.conversationId)}
                          className="rounded-md p-1 text-emerald-600 hover:bg-emerald-500/15"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Two-Column Metric Cards */}
          <div className="mb-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={cycleLeftMetric}
              title={
                settings.language === 'en'
                  ? 'Click to switch: Cache Hit / Daily Budget / Weekly Budget'
                  : '点击切换：缓存命中率 / 自设日预算 / 自设周预算'
              }
              className="flex flex-col justify-between rounded-2xl p-3 text-left transition-transform active:scale-[0.99]"
              style={{ backgroundColor: theme.subCardBg }}
            >
              <div className="text-[11px]" style={{ color: theme.textSecondary }}>
                {leftCardData.title}
              </div>
              <div className="my-1 flex items-baseline gap-0.5">
                <RollingNumber
                  value={String(leftCardData.pct)}
                  className="text-[30px] font-extrabold leading-none tracking-tight"
                />
                <span className="text-sm font-bold opacity-80">%</span>
              </div>
              <div
                className="mb-1.5 h-1.5 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: theme.progressTrack }}
              >
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(2, leftCardData.pct)}%`,
                    backgroundColor: theme.progressFill
                  }}
                />
              </div>
              <div className="text-[10px]" style={{ color: theme.textMuted }}>
                {leftCardData.sub}
              </div>
            </button>

            <div
              className="flex flex-col justify-between rounded-2xl p-2.5"
              style={{ backgroundColor: theme.subCardBg }}
            >
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span
                  className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
                  style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
                >
                  Token
                </span>
                <button
                  type="button"
                  onClick={cycleRange}
                  className="rounded px-1 text-[11px] font-medium hover:bg-black/5"
                  style={{ color: theme.textSecondary }}
                >
                  {range} ▾
                </button>
              </div>
              <TokenTrendChart
                buckets={stats?.series[range] ?? []}
                theme={theme}
                currency={settings.currency}
                exchangeRate={settings.exchangeRate}
                height={76}
                compact
              />
            </div>
          </div>

          {/* Realtime & Today Pills */}
          <div className="relative mb-2.5 grid grid-cols-2 gap-2 text-[12px]">
            <div
              onMouseEnter={() => setShowRealtimePop(true)}
              onMouseLeave={() => setShowRealtimePop(false)}
              className="flex cursor-default items-center justify-between rounded-xl px-2.5 py-1.5"
              style={{ backgroundColor: theme.subCardBg }}
            >
              <span style={{ color: theme.textSecondary }}>{t.metrics.realtime}</span>
              <span className="font-semibold tabular-nums">
                <RollingNumber value={String(stats?.realtime.tokensPerSec ?? 0)} />{' '}
                <span className="text-[10px] font-normal" style={{ color: theme.textMuted }}>
                  tok/s
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => onOpenPanel('overview')}
              className="flex items-center justify-between rounded-xl px-2.5 py-1.5 transition-opacity hover:opacity-85"
              style={{ backgroundColor: theme.subCardBg }}
            >
              <span style={{ color: theme.textSecondary }}>{t.metrics.today}</span>
              <span className="flex items-center gap-0.5 font-semibold tabular-nums">
                <RollingNumber value={formatTokens(stats?.today.totalTokens ?? 0)} />
                <ChevronRight className="h-3 w-3 opacity-60" />
              </span>
            </button>

            {showRealtimePop && stats && stats.realtime.perSession.length > 0 && (
              <div
                className="absolute -top-2 left-0 z-30 w-full -translate-y-full rounded-xl border p-2.5 text-[11px] shadow-xl backdrop-blur-xl"
                style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
              >
                <div className="mb-1 font-semibold" style={{ color: theme.textSecondary }}>
                  {settings.language === 'en' ? 'Active Sessions Today' : '今日活跃会话用量'}
                </div>
                <div className="space-y-1">
                  {stats.realtime.perSession.slice(0, 4).map((ps) => (
                    <div key={ps.conversationId} className="flex items-center justify-between gap-2">
                      <span className="truncate">{ps.title}</span>
                      <span className="shrink-0 tabular-nums" style={{ color: theme.accent }}>
                        {formatTokens(ps.todayTokens)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Sub-Tabs */}
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'budget', label: t.metrics.budgetDetail },
                  { id: 'tokens', label: t.metrics.tokenDetail },
                  { id: 'projects', label: t.metrics.projectCost }
                ] as const
              ).map((st) => {
                const active = detailTab === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setDetailTab(st.id)}
                    className="rounded-lg px-2 py-1 font-medium transition-colors"
                    style={{
                      backgroundColor: active ? theme.pillActiveBg : 'transparent',
                      color: active ? theme.pillActiveText : theme.textSecondary
                    }}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              className="rounded-full p-1 hover:bg-black/5"
              style={{ color: theme.textMuted }}
            >
              <Info className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Detail Content */}
          <div className="border-t pt-2 text-[12px]" style={{ borderColor: theme.divider }}>
            {detailTab === 'budget' && stats && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{t.metrics.weeklyWindow}</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(stats.budget.weeklyUsd, settings.currency, settings.exchangeRate)}{' '}
                    / {formatCurrency(stats.budget.weeklyLimitUsd, settings.currency, settings.exchangeRate)}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between text-[11px]"
                  style={{ color: theme.textMuted }}
                >
                  <span>
                    {t.metrics.todayEst}{' '}
                    {formatCurrency(stats.today.costUsd, settings.currency, settings.exchangeRate)}
                  </span>
                  <span>
                    {t.metrics.cacheHit} {stats.today.cacheHitRate}%
                  </span>
                </div>
              </div>
            )}

            {detailTab === 'tokens' && stats && (
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span style={{ color: theme.textSecondary }}>{t.metrics.todayBreakdown}</span>
                  <span className="font-medium tabular-nums">
                    {formatTokens(stats.today.inputTokens)} /{' '}
                    {formatTokens(stats.today.cacheReadTokens)} /{' '}
                    {formatTokens(stats.today.outputTokens)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: theme.textSecondary }}>
                    {t.metrics.allTimeTotal(stats.allTime.conversations)}
                  </span>
                  <span className="font-semibold tabular-nums" style={{ color: theme.accent }}>
                    {formatTokens(stats.allTime.totalTokens)}
                  </span>
                </div>
              </div>
            )}

            {detailTab === 'projects' && stats && (
              <div className="space-y-1 text-[11px]">
                {stats.projects.slice(0, 2).map((p) => (
                  <div key={p.workspace} className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{p.displayName}</span>
                    <span className="shrink-0 tabular-nums" style={{ color: theme.textSecondary }}>
                      {formatTokens(p.totalTokens)} ·{' '}
                      <strong style={{ color: theme.textPrimary }}>
                        {formatCurrency(p.costUsd, settings.currency, settings.exchangeRate)}
                      </strong>
                    </span>
                  </div>
                ))}
                {stats.projects.length > 2 && (
                  <button
                    type="button"
                    onClick={() => onOpenPanel('projects')}
                    className="text-[10px] font-medium hover:underline"
                    style={{ color: theme.accent }}
                  >
                    {t.metrics.viewAllProjects(stats.projects.length)}
                  </button>
                )}
              </div>
            )}

            {showInfo && (
              <div
                className="mt-2 rounded-lg px-2 py-1.5 text-[10px] leading-relaxed"
                style={{ backgroundColor: theme.subCardBg, color: theme.textSecondary }}
              >
                {t.metrics.scopeNotice}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INTEGRATED CHAT */}
      {mainTab === 'chat' && (
        <div className="flex h-[328px] flex-col">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="font-semibold" style={{ color: theme.textSecondary }}>
              {settings.chat.model || '未配置模型'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenPanel('settings')}
                className="text-[10px] hover:underline"
                style={{ color: theme.accent }}
              >
                {settings.language === 'en' ? 'API Config' : '配置接口'}
              </button>
              {chatHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setChatHistory([]);
                    setChatError('');
                  }}
                  title={t.chat.clear}
                  className="rounded p-0.5 opacity-70 hover:opacity-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div
            className="no-scrollbar mb-2 flex-1 space-y-2 overflow-y-auto rounded-xl p-2.5 text-[11px]"
            style={{ backgroundColor: theme.subCardBg }}
          >
            {chatHistory.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <p style={{ color: theme.textMuted }}>{t.chat.emptyHint}</p>
                {!settings.chat.apiKey && !settings.chat.baseUrl.includes('localhost') && !settings.chat.baseUrl.includes('127.0.0.1') && (
                  <button
                    type="button"
                    onClick={() => onOpenPanel('settings')}
                    className="rounded-lg px-2.5 py-1 text-[11px] font-medium"
                    style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
                  >
                    {t.chat.configureHint}
                  </button>
                )}
                <div className="mt-1 flex flex-wrap justify-center gap-1">
                  {t.chat.quickPrompts.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => void sendChatText(qp)}
                      className="rounded-full border px-2 py-0.5 text-[10px]"
                      style={{ borderColor: theme.cardBorder, color: theme.textSecondary }}
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {chatHistory.map((m, idx) => (
                  <div
                    key={`${m.ts}-${idx}`}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className="max-w-[85%] whitespace-pre-wrap rounded-2xl px-2.5 py-1.5 leading-relaxed"
                      style={{
                        backgroundColor:
                          m.role === 'user' ? theme.pillActiveBg : theme.cardBg,
                        color: m.role === 'user' ? theme.pillActiveText : theme.textPrimary
                      }}
                    >
                      {m.content}
                    </div>
                  </div>
                ))}
                {chatSending && (
                  <div className="text-[10px] opacity-70">{t.chat.thinking}</div>
                )}
                <div ref={chatEndRef} />
              </>
            )}
          </div>

          {chatError && (
            <div className="mb-1.5 rounded-lg bg-rose-500/15 px-2 py-1 text-[10px] text-rose-400">
              {chatError}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void sendChatText(chatInput);
                }
              }}
              placeholder={t.chat.placeholder}
              className="flex-1 rounded-xl border px-2.5 py-1.5 text-[11px] outline-none"
              style={{
                backgroundColor: theme.subCardBg,
                borderColor: theme.cardBorder,
                color: theme.textPrimary
              }}
            />
            <button
              type="button"
              disabled={chatSending || !chatInput.trim()}
              onClick={() => void sendChatText(chatInput)}
              className="flex h-8 w-8 items-center justify-center rounded-xl disabled:opacity-40"
              style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: MODELS */}
      {mainTab === 'models' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-semibold">
              {settings.language === 'en' ? 'Local Model Usage' : '本机模型用量分布'}
            </span>
            <button
              type="button"
              onClick={() => onOpenPanel('models')}
              className="text-[11px] font-medium hover:underline"
              style={{ color: theme.accent }}
            >
              {settings.language === 'en' ? 'Price Table →' : '编辑单价表 →'}
            </button>
          </div>

          <div className="no-scrollbar max-h-[275px] space-y-2 overflow-y-auto">
            {(stats?.models ?? []).slice(0, 6).map((m) => (
              <div
                key={m.model}
                className="rounded-xl p-2.5 text-[11px]"
                style={{ backgroundColor: theme.subCardBg }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{m.model}</span>
                  <span
                    className="shrink-0 font-semibold tabular-nums"
                    style={{ color: theme.accent }}
                  >
                    {formatCurrency(m.costUsd, settings.currency, settings.exchangeRate)}
                  </span>
                </div>
                <div
                  className="my-1.5 h-1.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: theme.progressTrack }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(2, m.sharePct)}%`, backgroundColor: theme.barColor }}
                  />
                </div>
                <div
                  className="flex justify-between text-[10px]"
                  style={{ color: theme.textMuted }}
                >
                  <span>
                    {formatTokens(m.totalTokens)} ({m.sharePct}%)
                  </span>
                  <span>{m.responses} 次响应</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: INLINE SETTINGS */}
      {mainTab === 'settings' && (
        <div className="no-scrollbar max-h-[330px] space-y-2 overflow-y-auto text-[11px]">
          {/* Theme + Language */}
          <div className="rounded-xl p-2.5" style={{ backgroundColor: theme.subCardBg }}>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-medium" style={{ color: theme.textSecondary }}>
                {settings.language === 'en' ? 'Theme & Language' : '主题与语言'}
              </span>
              <div className="flex gap-1">
                {(['zh-CN', 'en'] as const).map((lng) => (
                  <button
                    key={lng}
                    type="button"
                    onClick={() => onUpdateSettings({ language: lng })}
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor:
                        settings.language === lng ? theme.pillActiveBg : 'transparent',
                      color: settings.language === lng ? theme.pillActiveText : theme.textMuted
                    }}
                  >
                    {lng === 'zh-CN' ? '中文' : 'EN'}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(THEMES) as ThemeId[]).map((tid) => {
                const th = THEMES[tid];
                const selected = settings.theme === tid;
                return (
                  <button
                    key={tid}
                    type="button"
                    onClick={() => onUpdateSettings({ theme: tid })}
                    className="flex flex-col items-center gap-1 rounded-lg border py-1 text-[10px]"
                    style={{
                      borderColor: selected ? theme.accent : 'transparent',
                      backgroundColor: selected ? theme.pillActiveBg : 'transparent'
                    }}
                  >
                    <span
                      className="h-3.5 w-3.5 rounded-full border border-black/15"
                      style={{ backgroundColor: th.swatch }}
                    />
                    <span>{th.name.slice(0, 2)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pet & Behaviors */}
          <div className="space-y-1.5 rounded-xl p-2.5" style={{ backgroundColor: theme.subCardBg }}>
            <div className="flex items-center justify-between">
              <span>{settings.language === 'en' ? 'Show Pet' : '显示猫娘（关=仅卡片）'}</span>
              <button
                type="button"
                onClick={() => onUpdateSettings({ showPet: !settings.showPet })}
                className="flex items-center gap-1 rounded-lg px-2 py-0.5 font-medium"
                style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
              >
                {settings.showPet ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                {settings.showPet ? '开启' : '仅卡片'}
              </button>
            </div>

            {settings.showPet && (
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: theme.textSecondary }}>
                  {settings.language === 'en' ? 'Scale' : '缩放'}{' '}
                  {Math.round(settings.petScale * 100)}%
                </span>
                <input
                  type="range"
                  min={0.7}
                  max={1.35}
                  step={0.05}
                  value={settings.petScale}
                  onChange={(e) => onUpdateSettings({ petScale: Number(e.target.value) })}
                  className="w-28 accent-[#6B5BD6]"
                />
              </div>
            )}
          </div>

          {/* Fullscreen Yield / Auto-Collapse / Sound / Walk */}
          <div className="space-y-1.5 rounded-xl p-2.5" style={{ backgroundColor: theme.subCardBg }}>
            <div className="flex items-center justify-between">
              <span>{settings.language === 'en' ? 'Fullscreen Yield' : '全屏游戏/视频让位'}</span>
              <input
                type="checkbox"
                checked={settings.fullscreenYield === 'hide'}
                onChange={(e) =>
                  onUpdateSettings({ fullscreenYield: e.target.checked ? 'hide' : 'off' })
                }
                className="h-3.5 w-3.5 accent-[#6B5BD6]"
              />
            </div>

            <div className="flex items-center justify-between">
              <span>{settings.language === 'en' ? 'Auto-collapse' : '闲置自动收起'}</span>
              <select
                value={settings.autoCollapseSec}
                onChange={(e) => onUpdateSettings({ autoCollapseSec: Number(e.target.value) })}
                className="rounded-lg border px-1.5 py-0.5 text-[10px]"
                style={{
                  backgroundColor: theme.cardBg,
                  borderColor: theme.cardBorder,
                  color: theme.textPrimary
                }}
              >
                <option value={0}>关闭</option>
                <option value={15}>15 秒</option>
                <option value={30}>30 秒</option>
                <option value={60}>60 秒</option>
              </select>
            </div>

            <div className="flex items-center justify-between">
              <span>{settings.language === 'en' ? 'Chime Sound' : '完成/报错提示音'}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => playPetSound('done')}
                  title={t.panel.testSound}
                  className="rounded p-0.5 hover:bg-black/10"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
                <input
                  type="checkbox"
                  checked={settings.soundEnabled}
                  onChange={(e) => onUpdateSettings({ soundEnabled: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#6B5BD6]"
                />
              </div>
            </div>

            {settings.showPet && (
              <div className="flex items-center justify-between">
                <span>{settings.language === 'en' ? 'Idle Stroll' : '自主散步'}</span>
                <input
                  type="checkbox"
                  checked={settings.petWalkEnabled}
                  onChange={(e) => onUpdateSettings({ petWalkEnabled: e.target.checked })}
                  className="h-3.5 w-3.5 accent-[#6B5BD6]"
                />
              </div>
            )}
          </div>

          {/* Hook Plugin & Demo */}
          <div className="space-y-1.5 rounded-xl p-2.5" style={{ backgroundColor: theme.subCardBg }}>
            <div className="flex items-center justify-between">
              <span style={{ color: theme.textSecondary }}>Hook 实时插件</span>
              <span
                className={
                  diag?.pluginInstalled ? 'font-medium text-emerald-600' : 'text-amber-600'
                }
              >
                {diag?.pluginInstalled ? '已安装' : '未安装'}
              </span>
            </div>
            {pluginTip && (
              <div className="text-[10px]" style={{ color: theme.accent }}>
                {pluginTip}
              </div>
            )}
            <div className="flex gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={handleTogglePlugin}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg py-1 font-medium"
                style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
              >
                {diag?.pluginInstalled ? (
                  <>
                    <Unplug className="h-3 w-3" /> 卸载插件
                  </>
                ) : (
                  <>
                    <Plug className="h-3 w-3" /> 安装插件
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onRunDemo}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg py-1 font-medium"
                style={{ backgroundColor: theme.pillBg, color: theme.textPrimary }}
              >
                <Play className="h-3 w-3" /> 演示状态
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenPanel('settings')}
            className="w-full rounded-xl py-1.5 text-center font-semibold"
            style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
          >
            {settings.language === 'en'
              ? 'Open Full Data Center & Chat Config →'
              : '打开完整数据中心 / 聊天配置 →'}
          </button>
        </div>
      )}
    </div>
  );
}
