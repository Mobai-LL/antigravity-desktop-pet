import { calculateCostUsd, formatTokens } from './pricing.js';
import { classifyTool } from './tool-classifier.js';
import type {
  AppSettings,
  ConversationMeta,
  CurrencyCode,
  DailyReportData,
  DashboardStats,
  ModelStatsItem,
  ProjectCostItem,
  SeriesBucket,
  TimeRangeKey,
  TokenTotals,
  ToolStatsItem,
  TranscriptResponseRecord
} from './types.js';

const BOOK_CATALOG = [
  { title: '三体（全三册）', author: '刘慈欣', tokens: 650_000 },
  { title: '哈利·波特（全七册）', author: 'J.K.罗琳', tokens: 1_450_000 },
  { title: '红楼梦', author: '曹雪芹', tokens: 580_000 },
  { title: '深入理解计算机系统 (CSAPP)', author: 'Bryant', tokens: 520_000 },
  { title: '小王子', author: '圣埃克苏佩里', tokens: 24_000 }
];

function emptyTotals(): TokenTotals {
  return {
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    responses: 0,
    toolCalls: 0,
    cacheHitRate: 0
  };
}

function finalizeTotals(t: TokenTotals): TokenTotals {
  t.totalTokens = t.inputTokens + t.cacheReadTokens + t.outputTokens;
  const denom = t.inputTokens + t.cacheReadTokens;
  t.cacheHitRate = denom > 0 ? Number(((t.cacheReadTokens / denom) * 100).toFixed(1)) : 0;
  return t;
}

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfLocalWeek(ts: number): number {
  const d = new Date(ts);
  const day = d.getDay(); // 0 = Sun
  const diff = day === 0 ? 6 : day - 1; // Monday start
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function formatDateKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatShortDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function extractWorkspaceDisplayName(workspace: string): string {
  if (!workspace || workspace === '未归属项目') return '未归属项目';
  const cleaned = workspace.replace(/^file:\/\/\//i, '').replace(/\\/g, '/');
  let decoded = cleaned;
  try {
    decoded = decodeURIComponent(cleaned);
  } catch {
    // ignore
  }
  const parts = decoded.split('/').filter(Boolean);
  return parts[parts.length - 1] || decoded;
}

function createBucket(key: string, label: string): SeriesBucket {
  return {
    key,
    label,
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costUsd: 0,
    responses: 0,
    avgTokPerTurn: 0,
    byModel: {}
  };
}

function addToBucket(
  bucket: SeriesBucket,
  rec: TranscriptResponseRecord,
  costUsd: number
): void {
  const total = rec.inputTokens + rec.cacheReadTokens + rec.outputTokens;
  bucket.inputTokens += rec.inputTokens;
  bucket.cacheReadTokens += rec.cacheReadTokens;
  bucket.outputTokens += rec.outputTokens;
  bucket.totalTokens += total;
  bucket.costUsd += costUsd;
  if (total > 0) {
    bucket.responses += 1;
    bucket.avgTokPerTurn = Math.round(bucket.totalTokens / bucket.responses);
  }

  if (total > 0) {
    if (!bucket.byModel[rec.model]) {
      bucket.byModel[rec.model] = { tokens: 0, costUsd: 0 };
    }
    bucket.byModel[rec.model].tokens += total;
    bucket.byModel[rec.model].costUsd += costUsd;
  }
}

function buildResetLabels(now: number): {
  nextDailyResetLabel: string;
  nextWeeklyResetLabel: string;
} {
  const tomorrow = startOfLocalDay(now) + 24 * 3600_000;
  const dailyHours = Math.max(1, Math.ceil((tomorrow - now) / 3600_000));
  const nextMonday = startOfLocalWeek(now) + 7 * 24 * 3600_000;
  const weeklyDays = Math.max(1, Math.ceil((nextMonday - now) / (24 * 3600_000)));
  return {
    nextDailyResetLabel: `${dailyHours}小时后重置`,
    nextWeeklyResetLabel: `${weeklyDays}天后重置`
  };
}

function pickCatgirlComment(yesterdayTokens: number, peakHourLabel: string): string {
  if (yesterdayTokens === 0) {
    return '昨天猫娘在屏幕角落打了一整天盹，今天一起加油写代码喵~';
  }
  if (yesterdayTokens > 20_000_000) {
    return `昨天居然燃尽了 ${formatTokens(yesterdayTokens)} Token！${peakHourLabel} 火力全开，记得多喝水休息喵！`;
  }
  if (yesterdayTokens > 3_000_000) {
    return `昨天效率超高喵！在 ${peakHourLabel} 产出最密集，继续保持这个节奏~`;
  }
  return `昨天稳稳推进了 ${formatTokens(yesterdayTokens)} Token，猫娘一直都在旁边陪着你喵~`;
}

export function computeDashboardStats(
  responses: TranscriptResponseRecord[],
  metas: Map<string, ConversationMeta>,
  settings: AppSettings,
  now = Date.now()
): DashboardStats {
  const todayStart = startOfLocalDay(now);
  const yesterdayStart = todayStart - 24 * 3600_000;
  const weekStart = startOfLocalWeek(now);
  const fiveHoursCutoff = now - 5 * 3600_000;
  const sevenDaysStart = todayStart - 6 * 24 * 3600_000;
  const thirtyDaysStart = todayStart - 29 * 24 * 3600_000;
  const realtimeWindowSec = 120;
  const realtimeCutoff = now - realtimeWindowSec * 1000;

  const today = emptyTotals();
  const allTime = emptyTotals();
  const yesterday = emptyTotals();
  const allConvIds = new Set<string>();
  const yesterdayConvIds = new Set<string>();

  let weeklyUsd = 0;
  const famAcc = {
    gemini: { h5Usd: 0, h5Tok: 0, h5Earliest: 0, wkUsd: 0, wkTok: 0 },
    claudeGpt: { h5Usd: 0, h5Tok: 0, h5Earliest: 0, wkUsd: 0, wkTok: 0 }
  };

  // 24h buckets (00..23 of today)
  const buckets24h: SeriesBucket[] = Array.from({ length: 24 }, (_, h) =>
    createBucket(pad2(h), `${pad2(h)}时`)
  );

  // Yesterday 24h hourly buckets for daily report
  const yesterdayHourly = Array.from({ length: 24 }, (_, h) => ({
    hour: `${pad2(h)}时`,
    tokens: 0,
    costUsd: 0
  }));

  // 7d & 30d buckets
  const map7d = new Map<string, SeriesBucket>();
  for (let i = 6; i >= 0; i--) {
    const dayTs = todayStart - i * 24 * 3600_000;
    const key = formatDateKey(dayTs);
    map7d.set(key, createBucket(key, formatShortDate(dayTs)));
  }

  const map30d = new Map<string, SeriesBucket>();
  for (let i = 29; i >= 0; i--) {
    const dayTs = todayStart - i * 24 * 3600_000;
    const key = formatDateKey(dayTs);
    map30d.set(key, createBucket(key, formatShortDate(dayTs)));
  }

  const mapAll = new Map<string, SeriesBucket>();

  // Model & tool & project accumulators
  const modelMap = new Map<string, ModelStatsItem>();
  const toolMap = new Map<string, ToolStatsItem>();
  const yesterdayTools = new Map<string, number>();
  const yesterdayModels = new Map<string, number>();

  const projectMap = new Map<
    string,
    {
      workspace: string;
      displayName: string;
      totalTokens: number;
      inputTokens: number;
      cacheReadTokens: number;
      outputTokens: number;
      costUsd: number;
      responses: number;
      lastActiveAt: number;
      convs: Map<
        string,
        {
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
      >;
    }
  >();

  // Realtime per-session accumulator
  const realtimeSessionTokens = new Map<string, number>();
  const todaySessionTokens = new Map<string, number>();
  let realtimeTotalTokens = 0;

  for (const rec of responses) {
    const costUsd = calculateCostUsd(
      rec.model,
      rec.inputTokens,
      rec.cacheReadTokens,
      rec.outputTokens,
      settings.customPrices
    );
    const total = rec.inputTokens + rec.cacheReadTokens + rec.outputTokens;
    const toolCount = rec.toolNames.length;

    allConvIds.add(rec.conversationId);
    allTime.inputTokens += rec.inputTokens;
    allTime.cacheReadTokens += rec.cacheReadTokens;
    allTime.outputTokens += rec.outputTokens;
    allTime.costUsd += costUsd;
    allTime.responses += 1;
    allTime.toolCalls += toolCount;

    if (rec.createdAt >= todayStart) {
      today.inputTokens += rec.inputTokens;
      today.cacheReadTokens += rec.cacheReadTokens;
      today.outputTokens += rec.outputTokens;
      today.costUsd += costUsd;
      today.responses += 1;
      today.toolCalls += toolCount;

      const hour = new Date(rec.createdAt).getHours();
      addToBucket(buckets24h[hour], rec, costUsd);

      todaySessionTokens.set(
        rec.conversationId,
        (todaySessionTokens.get(rec.conversationId) ?? 0) + total
      );
    }

    if (rec.createdAt >= yesterdayStart && rec.createdAt < todayStart) {
      yesterdayConvIds.add(rec.conversationId);
      yesterday.inputTokens += rec.inputTokens;
      yesterday.cacheReadTokens += rec.cacheReadTokens;
      yesterday.outputTokens += rec.outputTokens;
      yesterday.costUsd += costUsd;
      yesterday.responses += 1;
      yesterday.toolCalls += toolCount;

      const h = new Date(rec.createdAt).getHours();
      yesterdayHourly[h].tokens += total;
      yesterdayHourly[h].costUsd += costUsd;
      yesterdayModels.set(rec.model, (yesterdayModels.get(rec.model) ?? 0) + total);
      for (const tn of rec.toolNames) {
        yesterdayTools.set(tn, (yesterdayTools.get(tn) ?? 0) + 1);
      }
    }

    if (rec.createdAt >= weekStart) {
      weeklyUsd += costUsd;
    }

    const famKey = /gemini/i.test(rec.model)
      ? 'gemini'
      : /claude|gpt|sonnet|opus|haiku|\bo[134]\b/i.test(rec.model)
        ? 'claudeGpt'
        : null;
    if (famKey) {
      const f = famAcc[famKey];
      if (rec.createdAt >= weekStart) {
        f.wkUsd += costUsd;
        f.wkTok += total;
      }
      if (rec.createdAt >= fiveHoursCutoff && rec.createdAt <= now + 5000) {
        f.h5Usd += costUsd;
        f.h5Tok += total;
        if (f.h5Earliest === 0 || rec.createdAt < f.h5Earliest) {
          f.h5Earliest = rec.createdAt;
        }
      }
    }

    if (rec.createdAt >= realtimeCutoff && rec.createdAt <= now + 5000) {
      // For tok/s speed feel, count uncached input + output (or output+input), matching dev expectation
      const activeTokens = rec.inputTokens + rec.outputTokens;
      realtimeTotalTokens += activeTokens;
      realtimeSessionTokens.set(
        rec.conversationId,
        (realtimeSessionTokens.get(rec.conversationId) ?? 0) + activeTokens
      );
    }

    const dayKey = formatDateKey(rec.createdAt);
    if (rec.createdAt >= sevenDaysStart) {
      const b7 = map7d.get(dayKey);
      if (b7) addToBucket(b7, rec, costUsd);
    }
    if (rec.createdAt >= thirtyDaysStart) {
      const b30 = map30d.get(dayKey);
      if (b30) addToBucket(b30, rec, costUsd);
    }
    let bAll = mapAll.get(dayKey);
    if (!bAll) {
      bAll = createBucket(dayKey, formatShortDate(rec.createdAt));
      mapAll.set(dayKey, bAll);
    }
    addToBucket(bAll, rec, costUsd);

    // Model stats (skip pre-telemetry 0-token legacy records so Unknown 0% doesn't clutter charts)
    if (total > 0) {
      let mItem = modelMap.get(rec.model);
      if (!mItem) {
        mItem = {
          model: rec.model,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          costUsd: 0,
          responses: 0,
          sharePct: 0
        };
        modelMap.set(rec.model, mItem);
      }
      mItem.inputTokens += rec.inputTokens;
      mItem.cacheReadTokens += rec.cacheReadTokens;
      mItem.outputTokens += rec.outputTokens;
      mItem.totalTokens += total;
      mItem.costUsd += costUsd;
      mItem.responses += 1;
    }

    // Tool stats
    for (const tn of rec.toolNames) {
      const existing = toolMap.get(tn);
      if (existing) {
        existing.count += 1;
      } else {
        toolMap.set(tn, { name: tn, category: classifyTool(tn), count: 1 });
      }
    }

    // Project stats
    const meta = metas.get(rec.conversationId);
    const workspace = meta?.workspace || '未归属项目';
    let proj = projectMap.get(workspace);
    if (!proj) {
      proj = {
        workspace,
        displayName: extractWorkspaceDisplayName(workspace),
        totalTokens: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        responses: 0,
        lastActiveAt: rec.createdAt,
        convs: new Map()
      };
      projectMap.set(workspace, proj);
    }
    proj.totalTokens += total;
    proj.inputTokens += rec.inputTokens;
    proj.cacheReadTokens += rec.cacheReadTokens;
    proj.outputTokens += rec.outputTokens;
    proj.costUsd += costUsd;
    proj.responses += 1;
    if (rec.createdAt > proj.lastActiveAt) proj.lastActiveAt = rec.createdAt;

    let pConv = proj.convs.get(rec.conversationId);
    if (!pConv) {
      pConv = {
        conversationId: rec.conversationId,
        title: meta?.title || `会话 ${rec.conversationId.slice(0, 6)}`,
        totalTokens: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        responses: 0,
        lastActiveAt: rec.createdAt
      };
      proj.convs.set(rec.conversationId, pConv);
    }
    pConv.totalTokens += total;
    pConv.inputTokens += rec.inputTokens;
    pConv.cacheReadTokens += rec.cacheReadTokens;
    pConv.outputTokens += rec.outputTokens;
    pConv.costUsd += costUsd;
    pConv.responses += 1;
    if (rec.createdAt > pConv.lastActiveAt) pConv.lastActiveAt = rec.createdAt;
  }

  finalizeTotals(today);
  finalizeTotals(allTime);
  finalizeTotals(yesterday);

  const models: ModelStatsItem[] = Array.from(modelMap.values())
    .map((m) => ({
      ...m,
      sharePct:
        allTime.totalTokens > 0
          ? Number(((m.totalTokens / allTime.totalTokens) * 100).toFixed(1))
          : 0
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const projects: ProjectCostItem[] = Array.from(projectMap.values())
    .map((p) => ({
      workspace: p.workspace,
      displayName: p.displayName,
      totalTokens: p.totalTokens,
      inputTokens: p.inputTokens,
      cacheReadTokens: p.cacheReadTokens,
      outputTokens: p.outputTokens,
      costUsd: p.costUsd,
      conversationCount: p.convs.size,
      responses: p.responses,
      lastActiveAt: p.lastActiveAt,
      conversations: Array.from(p.convs.values()).sort((a, b) => b.costUsd - a.costUsd)
    }))
    .sort((a, b) => b.costUsd - a.costUsd);

  const tools: ToolStatsItem[] = Array.from(toolMap.values()).sort(
    (a, b) => b.count - a.count
  );

  const allSeriesSorted = Array.from(mapAll.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  const series: Record<TimeRangeKey, SeriesBucket[]> = {
    '24h': buckets24h,
    '7d': Array.from(map7d.values()),
    '30d': Array.from(map30d.values()),
    all: allSeriesSorted.slice(-60)
  };

  // Budget remaining %
  const dailyLimit = Math.max(0.01, settings.dailyBudgetUsd || 10);
  const weeklyLimit = Math.max(0.01, settings.weeklyBudgetUsd || 50);
  const dailyRemainingPct = Math.max(
    0,
    Math.min(100, Math.round((1 - today.costUsd / dailyLimit) * 100))
  );
  const weeklyRemainingPct = Math.max(
    0,
    Math.min(100, Math.round((1 - weeklyUsd / weeklyLimit) * 100))
  );
  const { nextDailyResetLabel, nextWeeklyResetLabel } = buildResetLabels(now);

  const buildFamilyBudget = (
    acc: { h5Usd: number; h5Tok: number; h5Earliest: number; wkUsd: number; wkTok: number },
    h5LimitRaw: number,
    wkLimitRaw: number
  ) => {
    const fiveHourLimitUsd = Math.max(0.01, h5LimitRaw || 5);
    const weeklyLimitUsd = Math.max(0.01, wkLimitRaw || 30);
    const fiveHourRemainingPct = Math.max(
      0,
      Math.min(100, Math.round((1 - acc.h5Usd / fiveHourLimitUsd) * 100))
    );
    const famWeeklyRemainingPct = Math.max(
      0,
      Math.min(100, Math.round((1 - acc.wkUsd / weeklyLimitUsd) * 100))
    );
    let nextFiveHourResetLabel = '5h 满额';
    if (acc.h5Earliest > 0) {
      const remMs = Math.max(60_000, acc.h5Earliest + 5 * 3600_000 - now);
      const hrs = Math.floor(remMs / 3600_000);
      const mins = Math.floor((remMs % 3600_000) / 60_000);
      nextFiveHourResetLabel = hrs > 0 ? `${hrs}h ${mins}m后回滚` : `${mins}m后回滚`;
    }
    return {
      fiveHourUsd: acc.h5Usd,
      fiveHourLimitUsd,
      fiveHourRemainingPct,
      fiveHourTokens: acc.h5Tok,
      weeklyUsd: acc.wkUsd,
      weeklyLimitUsd,
      weeklyRemainingPct: famWeeklyRemainingPct,
      weeklyTokens: acc.wkTok,
      nextFiveHourResetLabel
    };
  };

  const geminiBudget = buildFamilyBudget(
    famAcc.gemini,
    settings.gemini5hBudgetUsd,
    settings.geminiWeeklyBudgetUsd
  );
  const claudeGptBudget = buildFamilyBudget(
    famAcc.claudeGpt,
    settings.claude5hBudgetUsd,
    settings.claudeWeeklyBudgetUsd
  );

  // Realtime per-session
  const perSession = Array.from(todaySessionTokens.entries())
    .map(([conversationId, tTokens]) => {
      const rt = realtimeSessionTokens.get(conversationId) ?? 0;
      const meta = metas.get(conversationId);
      return {
        conversationId,
        title: meta?.title || `会话 ${conversationId.slice(0, 6)}`,
        tokensPerSec: Number((rt / realtimeWindowSec).toFixed(1)),
        todayTokens: tTokens
      };
    })
    .sort((a, b) => b.tokensPerSec - a.tokensPerSec || b.todayTokens - a.todayTokens)
    .slice(0, 6);

  // Daily report (Yesterday)
  let peakHourIdx = 0;
  for (let i = 1; i < yesterdayHourly.length; i++) {
    if (yesterdayHourly[i].tokens > yesterdayHourly[peakHourIdx].tokens) {
      peakHourIdx = i;
    }
  }
  const peakHour = yesterdayHourly[peakHourIdx];
  const topToolEntry = Array.from(yesterdayTools.entries()).sort((a, b) => b[1] - a[1])[0];
  const topModelEntry = Array.from(yesterdayModels.entries()).sort((a, b) => b[1] - a[1])[0];

  const bookEquivalents = BOOK_CATALOG.map((b) => ({
    title: b.title,
    author: b.author,
    count: Number((allTime.totalTokens / b.tokens).toFixed(1))
  }));

  const dailyReport: DailyReportData = {
    dateLabel: formatDateKey(yesterdayStart),
    yesterday: { ...yesterday, conversations: yesterdayConvIds.size },
    allTime: { ...allTime, conversations: allConvIds.size },
    peakHourLabel: peakHour.tokens > 0 ? peakHour.hour : '--',
    peakHourTokens: peakHour.tokens,
    topToolName: topToolEntry ? topToolEntry[0] : '无记录',
    topModelName: topModelEntry ? topModelEntry[0] : models[0]?.model ?? 'Unknown',
    hourly24: yesterdayHourly,
    bookEquivalents,
    catgirlComment: pickCatgirlComment(yesterday.totalTokens, peakHour.hour)
  };

  return {
    today,
    allTime: { ...allTime, conversations: allConvIds.size },
    realtime: {
      tokensPerSec: Number((realtimeTotalTokens / realtimeWindowSec).toFixed(1)),
      recentWindowSec: realtimeWindowSec,
      perSession
    },
    budget: {
      dailyUsd: today.costUsd,
      dailyLimitUsd: dailyLimit,
      dailyRemainingPct,
      weeklyUsd,
      weeklyLimitUsd: weeklyLimit,
      weeklyRemainingPct,
      nextDailyResetLabel,
      nextWeeklyResetLabel,
      gemini: geminiBudget,
      claudeGpt: claudeGptBudget
    },
    series,
    models,
    projects,
    tools,
    dailyReport,
    updatedAt: now
  };
}

export function exportProjectsCsv(
  projects: ProjectCostItem[],
  currency: CurrencyCode,
  exchangeRate: number
): string {
  const rate = currency === 'CNY' ? exchangeRate : 1;
  const header = [
    '项目名称',
    '路径',
    '会话数',
    '模型响应数',
    'Input Tokens',
    'Cache Read Tokens',
    'Output Tokens',
    'Total Tokens',
    `估算成本 (${currency})`
  ].join(',');

  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = projects.map((p) =>
    [
      escape(p.displayName),
      escape(p.workspace),
      p.conversationCount,
      p.responses,
      p.inputTokens,
      p.cacheReadTokens,
      p.outputTokens,
      p.totalTokens,
      (p.costUsd * rate).toFixed(4)
    ].join(',')
  );

  return '\uFEFF' + [header, ...rows].join('\n');
}
