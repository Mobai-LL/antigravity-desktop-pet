import { useEffect, useState } from 'react';
import {
  DEFAULT_MODEL_PRICES,
  formatCurrency,
  formatTokens,
  type AppSettings,
  type BridgeDiagnostics,
  type DashboardStats,
  type ResolvedSkin,
  type SeriesBucket,
  type ThemeId,
  type TimeRangeKey
} from '@agpet/core';
import {
  BarChart2,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FolderKanban,
  MessageSquare,
  Newspaper,
  Plug,
  RefreshCw,
  Settings,
  Sparkles,
  Unplug,
  Volume2
} from 'lucide-react';
import { getTranslations } from '../i18n';
import { playPetSound } from '../lib/sound';
import { THEMES } from '../styles/themes';
import { RollingNumber } from './RollingNumber';
import { TokenTrendChart } from './TokenTrendChart';

type PanelTab = 'overview' | 'projects' | 'models' | 'report' | 'settings';

export function DataCenterPanel({ initialTab = 'overview' }: { initialTab?: string }) {
  const [tab, setTab] = useState<PanelTab>(
    (['overview', 'projects', 'models', 'report', 'settings'].includes(initialTab)
      ? initialTab
      : 'overview') as PanelTab
  );
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [diag, setDiag] = useState<BridgeDiagnostics | null>(null);
  const [skins, setSkins] = useState<ResolvedSkin[]>([]);
  const [range, setRange] = useState<TimeRangeKey>('30d');
  const [search, setSearch] = useState('');
  const [expandedProject, setExpandedProject] = useState<string | null>(null);
  const [exportTip, setExportTip] = useState('');

  const loadAll = async () => {
    const [st, se, dg, sk] = await Promise.all([
      window.agpet.getStats(),
      window.agpet.getSettings(),
      window.agpet.getDiagnostics(),
      window.agpet.getSkins()
    ]);
    setStats(st);
    setSettings(se);
    setDiag(dg);
    setSkins(sk);
  };

  useEffect(() => {
    void loadAll();
    const unStats = window.agpet.onStatsUpdated(setStats);
    const unSet = window.agpet.onSettingsChanged(setSettings);
    const unTab = window.agpet.onPanelTab((tb) => {
      if (['overview', 'projects', 'models', 'report', 'settings'].includes(tb)) {
        setTab(tb as PanelTab);
      }
    });
    return () => {
      unStats();
      unSet();
      unTab();
    };
  }, []);

  const theme = THEMES[settings?.theme ?? 'lavender'];
  const t = getTranslations(settings?.language ?? 'zh-CN');
  const currency = settings?.currency ?? 'CNY';
  const rate = settings?.exchangeRate ?? 7.25;

  const updateSettings = async (patch: Partial<AppSettings>) => {
    const next = await window.agpet.setSettings(patch);
    setSettings(next);
  };

  const handleExportCsv = async () => {
    const res = await window.agpet.exportProjectsCsv();
    if (res.ok && res.filePath) {
      setExportTip(`已导出到：${res.filePath}`);
    }
  };

  const handleRefresh = async () => {
    const [st, dg, sk] = await Promise.all([
      window.agpet.refreshStats(),
      window.agpet.getDiagnostics(),
      window.agpet.getSkins()
    ]);
    setStats(st);
    setDiag(dg);
    setSkins(sk);
  };

  const filteredProjects = (stats?.projects ?? []).filter((p) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.workspace.toLowerCase().includes(q) ||
      p.conversations.some((c) => c.title.toLowerCase().includes(q))
    );
  });

  // Convert dailyReport.hourly24 into SeriesBucket[] for the interactive chart
  const yesterdayBuckets: SeriesBucket[] = (stats?.dailyReport.hourly24 ?? []).map((h) => ({
    key: h.hour,
    label: h.hour,
    inputTokens: h.tokens,
    cacheReadTokens: 0,
    outputTokens: 0,
    totalTokens: h.tokens,
    costUsd: h.costUsd,
    responses: h.tokens > 0 ? 1 : 0,
    avgTokPerTurn: h.tokens,
    byModel: {}
  }));

  const activeSkin = skins.find((s) => s.id === settings?.skinId) ?? skins[0];

  return (
    <div
      className="flex h-screen w-screen overflow-hidden"
      style={{ backgroundColor: theme.panelPageBg, color: theme.textPrimary }}
    >
      {/* Left Sidebar */}
      <aside
        className="flex w-52 shrink-0 flex-col justify-between border-r p-4"
        style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
      >
        <div>
          <div className="mb-5 flex items-center gap-2.5">
            <img
              src={activeSkin?.views.front ?? './sprites/front.png'}
              alt={t.appName}
              className="h-10 w-10 rounded-xl border object-cover object-top"
              style={{ borderColor: theme.cardBorder, backgroundColor: theme.subCardBg }}
            />
            <div>
              <div className="text-sm font-bold leading-tight">{t.appName}</div>
              <div className="text-[11px]" style={{ color: theme.textMuted }}>
                Antigravity Hub
              </div>
            </div>
          </div>

          <nav className="space-y-1 text-[13px]">
            {(
              [
                { id: 'overview', label: t.panel.overview, icon: BarChart2 },
                { id: 'projects', label: t.panel.projects, icon: FolderKanban },
                { id: 'models', label: t.panel.models, icon: Cpu },
                { id: 'report', label: t.panel.report, icon: Newspaper },
                { id: 'settings', label: t.panel.settings, icon: Settings }
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-medium transition-colors"
                  style={{
                    backgroundColor: active ? theme.pillActiveBg : 'transparent',
                    color: active ? theme.pillActiveText : theme.textSecondary
                  }}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          className="flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium"
          style={{ backgroundColor: theme.subCardBg, color: theme.textSecondary }}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t.panel.refreshLocal}
        </button>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-6">
        {!stats || !settings ? (
          <div className="flex h-full items-center justify-center text-sm opacity-70">
            {t.panel.loading}
          </div>
        ) : (
          <>
            {/* OVERVIEW */}
            {tab === 'overview' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <h1 className="text-lg font-bold">{t.panel.overview}</h1>
                  <span className="text-xs" style={{ color: theme.textMuted }}>
                    {t.metrics.scopeNotice}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-3.5">
                  {[
                    {
                      label: settings.language === 'en' ? 'Today Tokens' : '今日 Token',
                      value: formatTokens(stats.today.totalTokens),
                      sub: `${t.metrics.todayEst} ${formatCurrency(stats.today.costUsd, currency, rate)}`
                    },
                    {
                      label: settings.language === 'en' ? 'All-Time Tokens' : '历史累计 Token',
                      value: formatTokens(stats.allTime.totalTokens),
                      sub: `${stats.allTime.conversations} sessions · ${stats.allTime.responses} turns`
                    },
                    {
                      label: t.metrics.cacheTitle,
                      value: `${stats.today.cacheHitRate}%`,
                      sub: t.metrics.totalCache(stats.allTime.cacheHitRate)
                    },
                    {
                      label: t.metrics.weeklyTitle,
                      value: `${stats.budget.weeklyRemainingPct}%`,
                      sub: `${formatCurrency(stats.budget.weeklyUsd, currency, rate)} / ${formatCurrency(stats.budget.weeklyLimitUsd, currency, rate)}`
                    }
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-2xl border p-4"
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                    >
                      <div className="text-xs" style={{ color: theme.textSecondary }}>
                        {kpi.label}
                      </div>
                      <div className="mt-1.5 text-2xl font-extrabold tabular-nums">
                        <RollingNumber value={kpi.value} />
                      </div>
                      <div className="mt-1 text-[11px]" style={{ color: theme.textMuted }}>
                        {kpi.sub}
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold">
                        {settings.language === 'en'
                          ? 'Token & Cost Trend'
                          : 'Token 用量与估算成本趋势'}
                      </h2>
                      <p className="text-[11px]" style={{ color: theme.textMuted }}>
                        {settings.language === 'en'
                          ? 'Hover bars for per-model breakdown'
                          : '悬停柱状图可查看单日/单小时模型成本拆分'}
                      </p>
                    </div>
                    <div
                      className="flex rounded-xl p-0.5 text-xs"
                      style={{ backgroundColor: theme.pillBg }}
                    >
                      {(['24h', '7d', '30d', 'all'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setRange(r)}
                          className="rounded-lg px-2.5 py-1 font-medium"
                          style={{
                            backgroundColor: range === r ? theme.pillActiveBg : 'transparent',
                            color: range === r ? theme.pillActiveText : theme.textSecondary
                          }}
                        >
                          {r === 'all' ? (settings.language === 'en' ? 'All' : '全部') : r}
                        </button>
                      ))}
                    </div>
                  </div>

                  <TokenTrendChart
                    buckets={stats.series[range]}
                    theme={theme}
                    currency={currency}
                    exchangeRate={rate}
                    height={220}
                    compact={false}
                  />
                </div>

                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <h2 className="mb-3 text-sm font-bold">
                    {settings.language === 'en' ? 'Top Tools Called' : '常用工具调用排行'}
                  </h2>
                  <div className="grid grid-cols-3 gap-2.5">
                    {stats.tools.slice(0, 9).map((tool) => (
                      <div
                        key={tool.name}
                        className="flex items-center justify-between rounded-xl px-3 py-2 text-xs"
                        style={{ backgroundColor: theme.subCardBg }}
                      >
                        <span className="truncate font-mono">{tool.name}</span>
                        <span
                          className="font-semibold tabular-nums"
                          style={{ color: theme.accent }}
                        >
                          {tool.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* PROJECTS */}
            {tab === 'projects' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <h1 className="text-lg font-bold">{t.panel.projects}</h1>
                  <div className="flex items-center gap-2">
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t.panel.searchProjects}
                      className="rounded-xl border px-3 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: theme.cardBg,
                        borderColor: theme.cardBorder,
                        color: theme.textPrimary
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                      style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t.panel.exportCsv}
                    </button>
                  </div>
                </div>

                {exportTip && (
                  <div
                    className="rounded-xl px-3 py-2 text-xs"
                    style={{ backgroundColor: theme.subCardBg, color: theme.accent }}
                  >
                    {exportTip}
                  </div>
                )}

                <div className="space-y-2.5">
                  {filteredProjects.map((p) => {
                    const open = expandedProject === p.workspace;
                    return (
                      <div
                        key={p.workspace}
                        className="overflow-hidden rounded-2xl border"
                        style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedProject(open ? null : p.workspace)}
                          className="flex w-full items-center justify-between p-4 text-left"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {open ? (
                              <ChevronDown className="h-4 w-4 shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate text-sm font-bold">{p.displayName}</div>
                              <div
                                className="truncate text-[11px]"
                                style={{ color: theme.textMuted }}
                              >
                                {p.workspace} · {p.conversationCount} sessions · {p.responses} turns
                              </div>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div
                              className="text-sm font-bold tabular-nums"
                              style={{ color: theme.accent }}
                            >
                              {formatCurrency(p.costUsd, currency, rate)}
                            </div>
                            <div
                              className="text-[11px] tabular-nums"
                              style={{ color: theme.textSecondary }}
                            >
                              {formatTokens(p.totalTokens)}
                            </div>
                          </div>
                        </button>

                        {open && (
                          <div
                            className="divide-y border-t px-4 py-2"
                            style={{ borderColor: theme.divider, backgroundColor: theme.subCardBg }}
                          >
                            {p.conversations.map((c) => (
                              <div
                                key={c.conversationId}
                                className="flex items-center justify-between py-2 text-xs"
                              >
                                <div className="min-w-0 pr-4">
                                  <div className="truncate font-medium">{c.title}</div>
                                  <div className="text-[10px]" style={{ color: theme.textMuted }}>
                                    {c.responses} turns · In {formatTokens(c.inputTokens)} / Cache{' '}
                                    {formatTokens(c.cacheReadTokens)} / Out{' '}
                                    {formatTokens(c.outputTokens)}
                                  </div>
                                </div>
                                <div className="shrink-0 text-right tabular-nums">
                                  <div className="font-semibold">
                                    {formatCurrency(c.costUsd, currency, rate)}
                                  </div>
                                  <div className="text-[10px]" style={{ color: theme.textMuted }}>
                                    {formatTokens(c.totalTokens)}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* MODELS & PRICING */}
            {tab === 'models' && (
              <div className="space-y-5">
                <h1 className="text-lg font-bold">{t.panel.models}</h1>

                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="space-y-3">
                    {stats.models.map((m) => (
                      <div key={m.model} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">{m.model}</span>
                          <span className="tabular-nums">
                            {formatTokens(m.totalTokens)} ({m.sharePct}%) ·{' '}
                            <strong style={{ color: theme.accent }}>
                              {formatCurrency(m.costUsd, currency, rate)}
                            </strong>
                          </span>
                        </div>
                        <div
                          className="h-2 w-full overflow-hidden rounded-full"
                          style={{ backgroundColor: theme.progressTrack }}
                        >
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(1.5, m.sharePct)}%`,
                              backgroundColor: theme.barColor
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-bold">API Price Table (USD / 1M Tokens)</h2>
                      <p className="text-[11px]" style={{ color: theme.textMuted }}>
                        {settings.language === 'en'
                          ? 'Changes recompute all estimates immediately'
                          : '修改后立即重新计算全部成本估算'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => updateSettings({ customPrices: {} })}
                      className="rounded-lg px-2.5 py-1 text-xs font-medium"
                      style={{ backgroundColor: theme.subCardBg, color: theme.textSecondary }}
                    >
                      {settings.language === 'en' ? 'Reset Defaults' : '恢复默认单价'}
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr style={{ color: theme.textMuted }}>
                          <th className="py-2">Series</th>
                          <th className="py-2">Pattern</th>
                          <th className="py-2">Input ($)</th>
                          <th className="py-2">Cache ($)</th>
                          <th className="py-2">Output ($)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y" style={{ borderColor: theme.divider }}>
                        {DEFAULT_MODEL_PRICES.map((entry) => {
                          const cur = settings.customPrices[entry.id] ?? {
                            input: entry.input,
                            cacheRead: entry.cacheRead,
                            output: entry.output
                          };
                          const patchField = (
                            field: 'input' | 'cacheRead' | 'output',
                            val: number
                          ) => {
                            if (!Number.isFinite(val) || val < 0) return;
                            void updateSettings({
                              customPrices: { [entry.id]: { ...cur, [field]: val } }
                            });
                          };
                          return (
                            <tr key={entry.id}>
                              <td className="py-2 font-medium">{entry.label}</td>
                              <td
                                className="py-2 font-mono text-[11px]"
                                style={{ color: theme.textMuted }}
                              >
                                {entry.match}
                              </td>
                              {(['input', 'cacheRead', 'output'] as const).map((field) => (
                                <td key={field} className="py-2">
                                  <input
                                    type="number"
                                    step="0.05"
                                    value={cur[field]}
                                    onChange={(e) => patchField(field, Number(e.target.value))}
                                    className="w-20 rounded-lg border px-2 py-1 tabular-nums"
                                    style={{
                                      backgroundColor: theme.subCardBg,
                                      borderColor: theme.cardBorder,
                                      color: theme.textPrimary
                                    }}
                                  />
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* DAILY REPORT (with Yesterday 24h Curve!) */}
            {tab === 'report' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between">
                  <h1 className="text-lg font-bold">
                    {t.panel.report} · {stats.dailyReport.dateLabel}
                  </h1>
                  <label className="flex cursor-pointer items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={settings.autoDailyReport}
                      onChange={(e) => updateSettings({ autoDailyReport: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#6B5BD6]"
                    />
                    <span style={{ color: theme.textSecondary }}>
                      {settings.language === 'en'
                        ? 'Auto-open once per day'
                        : '每日首次启动自动弹出日报'}
                    </span>
                  </label>
                </div>

                {/* Catgirl Commentary Banner */}
                <div
                  className="flex items-center gap-4 rounded-2xl border p-4"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <img
                    src={activeSkin?.views.front ?? './sprites/front.png'}
                    alt={t.panel.catgirlComment}
                    className="h-16 w-16 rounded-2xl border object-cover object-top"
                    style={{ borderColor: theme.cardBorder, backgroundColor: theme.subCardBg }}
                  />
                  <div>
                    <div
                      className="mb-1 flex items-center gap-1.5 text-xs font-bold"
                      style={{ color: theme.accent }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {t.panel.catgirlComment}
                    </div>
                    <p className="text-sm font-medium leading-relaxed">
                      {stats.dailyReport.catgirlComment}
                    </p>
                  </div>
                </div>

                {/* Yesterday 24h Hourly Curve */}
                <div
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-bold">{t.panel.yesterdayHourly}</h2>
                    <span className="text-xs" style={{ color: theme.textMuted }}>
                      峰值 {stats.dailyReport.peakHourLabel} ·{' '}
                      {formatTokens(stats.dailyReport.peakHourTokens)}
                    </span>
                  </div>
                  <TokenTrendChart
                    buckets={yesterdayBuckets}
                    theme={theme}
                    currency={currency}
                    exchangeRate={rate}
                    height={175}
                    compact={false}
                  />
                </div>

                {/* Yesterday vs Books */}
                <div className="grid grid-cols-2 gap-4">
                  <div
                    className="rounded-2xl border p-4"
                    style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                  >
                    <div
                      className="mb-2 text-xs font-semibold"
                      style={{ color: theme.textSecondary }}
                    >
                      {t.panel.yesterdayMetrics} ({stats.dailyReport.dateLabel})
                    </div>
                    <div className="text-2xl font-extrabold tabular-nums">
                      {formatTokens(stats.dailyReport.yesterday.totalTokens)}
                    </div>
                    <div
                      className="mt-2 grid grid-cols-2 gap-2 text-xs"
                      style={{ color: theme.textSecondary }}
                    >
                      <div>
                        估算成本：
                        {formatCurrency(stats.dailyReport.yesterday.costUsd, currency, rate)}
                      </div>
                      <div>会话数：{stats.dailyReport.yesterday.conversations}</div>
                      <div>最忙时段：{stats.dailyReport.peakHourLabel}</div>
                      <div>最常用工具：{stats.dailyReport.topToolName}</div>
                    </div>
                  </div>

                  <div
                    className="rounded-2xl border p-4"
                    style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                  >
                    <div
                      className="mb-2 flex items-center gap-1.5 text-xs font-semibold"
                      style={{ color: theme.textSecondary }}
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      {t.panel.bookEquivalents}
                    </div>
                    <div className="space-y-1.5 text-xs">
                      {stats.dailyReport.bookEquivalents.map((b) => (
                        <div key={b.title} className="flex items-center justify-between">
                          <span>
                            《{b.title}》
                            <span className="ml-1 text-[10px]" style={{ color: theme.textMuted }}>
                              {b.author}
                            </span>
                          </span>
                          <span
                            className="font-bold tabular-nums"
                            style={{ color: theme.accent }}
                          >
                            ≈ {b.count} 本
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* DIAGNOSTICS, SKINS, CHAT CONFIG & PREFERENCES */}
            {tab === 'settings' && (
              <div className="space-y-5">
                <h1 className="text-lg font-bold">{t.panel.settings}</h1>

                {/* Diagnostics */}
                <div
                  className="rounded-2xl border p-5 text-xs"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-bold">{t.panel.diagnosticsTitle}</h2>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = diag?.pluginInstalled
                          ? await window.agpet.uninstallPlugin()
                          : await window.agpet.installPlugin();
                        setDiag(res.diagnostics);
                      }}
                      className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
                      style={{ backgroundColor: theme.pillActiveBg, color: theme.pillActiveText }}
                    >
                      {diag?.pluginInstalled ? (
                        <>
                          <Unplug className="h-3.5 w-3.5" /> 卸载 Hook 插件
                        </>
                      ) : (
                        <>
                          <Plug className="h-3.5 w-3.5" /> 一键安装 Hook 插件
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl p-3" style={{ backgroundColor: theme.subCardBg }}>
                      <div style={{ color: theme.textMuted }}>本地桥接地址</div>
                      <div className="mt-1 font-mono font-semibold">
                        127.0.0.1:{diag?.port ?? '-'}（收到 {diag?.eventsReceived ?? 0} 条事件）
                      </div>
                    </div>
                    <div className="rounded-xl p-3" style={{ backgroundColor: theme.subCardBg }}>
                      <div style={{ color: theme.textMuted }}>本机索引状态</div>
                      <div className="mt-1 font-semibold">
                        DB {diag?.dbReadable ? '可读 ✓' : '未读取'} · {diag?.transcriptCount ?? 0}{' '}
                        个会话 · {diag?.totalResponsesIndexed ?? 0} 条响应
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1">
                    {(diag?.discoveredSources ?? []).map((src) => (
                      <div
                        key={src.path}
                        className="flex items-center justify-between rounded-lg px-3 py-1.5"
                        style={{ backgroundColor: theme.subCardBg }}
                      >
                        <span className="font-mono text-[11px]">
                          [{src.source.toUpperCase()}] {src.path}
                        </span>
                        <span
                          className={src.exists ? 'font-semibold text-emerald-600' : 'opacity-50'}
                        >
                          {src.exists ? '已发现' : '不存在'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Chat Endpoint Config */}
                <div
                  className="space-y-3 rounded-2xl border p-5 text-xs"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <h2 className="flex items-center gap-1.5 text-sm font-bold">
                    <MessageSquare className="h-4 w-4" />
                    {t.panel.chatSettingsTitle}
                  </h2>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>API Base URL</span>
                      <input
                        value={settings.chat.baseUrl}
                        onChange={(e) =>
                          updateSettings({ chat: { ...settings.chat, baseUrl: e.target.value } })
                        }
                        placeholder="https://api.openai.com/v1"
                        className="rounded-xl border px-3 py-1.5 font-mono"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>Model Name</span>
                      <input
                        value={settings.chat.model}
                        onChange={(e) =>
                          updateSettings({ chat: { ...settings.chat, model: e.target.value } })
                        }
                        placeholder="gpt-4o-mini / deepseek-chat / qwen2.5"
                        className="rounded-xl border px-3 py-1.5 font-mono"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>
                        API Key（仅保存在本机 settings.json；本地 Ollama 可留空）
                      </span>
                      <input
                        type="password"
                        value={settings.chat.apiKey}
                        onChange={(e) =>
                          updateSettings({ chat: { ...settings.chat, apiKey: e.target.value } })
                        }
                        placeholder="sk-..."
                        className="rounded-xl border px-3 py-1.5 font-mono"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                    <label className="col-span-2 flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>角色人设 System Prompt</span>
                      <textarea
                        rows={2}
                        value={settings.chat.systemPrompt}
                        onChange={(e) =>
                          updateSettings({
                            chat: { ...settings.chat, systemPrompt: e.target.value }
                          })
                        }
                        className="rounded-xl border px-3 py-1.5"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                  </div>
                </div>

                {/* General Preferences */}
                <div
                  className="space-y-4 rounded-2xl border p-5 text-xs"
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.cardBorder }}
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold">{t.panel.preferencesTitle}</h2>
                    <button
                      type="button"
                      onClick={() => playPetSound('done')}
                      className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs"
                      style={{ backgroundColor: theme.subCardBg, color: theme.textPrimary }}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      {t.panel.testSound}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <label className="flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>自设日预算 (USD)</span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={settings.dailyBudgetUsd}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 1) updateSettings({ dailyBudgetUsd: v });
                        }}
                        className="rounded-xl border px-3 py-1.5"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>自设周预算 (USD)</span>
                      <input
                        type="number"
                        min={1}
                        step={5}
                        value={settings.weeklyBudgetUsd}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 1) updateSettings({ weeklyBudgetUsd: v });
                        }}
                        className="rounded-xl border px-3 py-1.5"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span style={{ color: theme.textSecondary }}>USD → CNY 汇率</span>
                      <input
                        type="number"
                        step="0.05"
                        value={settings.exchangeRate}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v > 0) updateSettings({ exchangeRate: v });
                        }}
                        className="rounded-xl border px-3 py-1.5"
                        style={{
                          backgroundColor: theme.subCardBg,
                          borderColor: theme.cardBorder,
                          color: theme.textPrimary
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(THEMES) as ThemeId[]).map((tid) => (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => updateSettings({ theme: tid })}
                        className="rounded-lg border px-2.5 py-1.5 text-[11px] font-medium"
                        style={{
                          borderColor: settings.theme === tid ? theme.accent : theme.cardBorder,
                          backgroundColor:
                            settings.theme === tid ? theme.pillActiveBg : theme.subCardBg
                        }}
                      >
                        {THEMES[tid].name}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    {(
                      [
                        { key: 'desktopNotify', label: '完成/报错系统通知' },
                        { key: 'soundEnabled', label: '轻柔星铃提示音' },
                        { key: 'dndEnabled', label: '免打扰模式（静默）' },
                        { key: 'petWalkEnabled', label: '空闲时桌面自主散步' },
                        { key: 'autoStart', label: '开机自动启动（打包版生效）' }
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.key}
                        className="flex cursor-pointer items-center justify-between rounded-xl px-3 py-2"
                        style={{ backgroundColor: theme.subCardBg }}
                      >
                        <span>{opt.label}</span>
                        <input
                          type="checkbox"
                          checked={settings[opt.key]}
                          onChange={(e) => updateSettings({ [opt.key]: e.target.checked })}
                          className="h-4 w-4 accent-[#6B5BD6]"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
