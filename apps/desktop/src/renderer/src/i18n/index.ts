import type { LanguageCode, PetAction } from '@agpet/core';

export interface Translations {
  appName: string;
  tabs: {
    status: string;
    chat: string;
    models: string;
    settings: string;
  };
  currentTasks: string;
  inProgress: (n: number) => string;
  completedCount: (n: number) => string;
  idleNow: string;
  idleShort: string;
  noTaskHint: string;
  demoBtn: string;
  metrics: {
    cacheTitle: string;
    dailyTitle: string;
    weeklyTitle: string;
    totalCache: (pct: number) => string;
    realtime: string;
    today: string;
    budgetDetail: string;
    tokenDetail: string;
    projectCost: string;
    weeklyWindow: string;
    todayEst: string;
    cacheHit: string;
    todayBreakdown: string;
    allTimeTotal: (convs: number) => string;
    viewAllProjects: (n: number) => string;
    scopeNotice: string;
  };
  chat: {
    placeholder: string;
    send: string;
    clear: string;
    thinking: string;
    emptyHint: string;
    configureHint: string;
    quickPrompts: string[];
  };
  panel: {
    overview: string;
    projects: string;
    models: string;
    report: string;
    settings: string;
    refreshLocal: string;
    loading: string;
    exportCsv: string;
    searchProjects: string;
    catgirlComment: string;
    yesterdayMetrics: string;
    yesterdayHourly: string;
    bookEquivalents: string;
    diagnosticsTitle: string;
    preferencesTitle: string;
    skinManagerTitle: string;
    openSkinsFolder: string;
    refreshSkins: string;
    chatSettingsTitle: string;
    testSound: string;
  };
  actions: Record<PetAction, string>;
}

const ZH_CN: Translations = {
  appName: '星空猫娘',
  tabs: {
    status: '状态',
    chat: '聊天',
    models: '模型',
    settings: '设置'
  },
  currentTasks: '当前任务',
  inProgress: (n) => `${n} 个进行中`,
  completedCount: (n) => `${n} 个已完成`,
  idleNow: '当前空闲待机',
  idleShort: '待机',
  noTaskHint: '在 Antigravity 发消息后这里会实时联动喵~',
  demoBtn: '演示',
  metrics: {
    cacheTitle: '今日缓存命中',
    dailyTitle: '自设日预算',
    weeklyTitle: '自设周预算',
    totalCache: (pct) => `累计命中 ${pct}%`,
    realtime: '实时',
    today: '今日',
    budgetDetail: '预算详情',
    tokenDetail: 'Token明细',
    projectCost: '项目成本',
    weeklyWindow: '本周自设预算',
    todayEst: '今日估算',
    cacheHit: '缓存命中',
    todayBreakdown: '今日输入 / 缓存 / 输出',
    allTimeTotal: (c) => `本机累计（${c} 会话）`,
    viewAllProjects: (n) => `查看全部 ${n} 个项目 →`,
    scopeNotice: '仅读取本机 Antigravity 日志，绝不上传；金额按 API 单价等价估算，不代表官方订阅扣费或云端额度。'
  },
  chat: {
    placeholder: '和猫娘聊点什么喵…（Enter 发送）',
    send: '发送',
    clear: '清空',
    thinking: '猫娘正在歪头组织语言喵…',
    emptyHint: '配置你自己的 OpenAI 兼容 / 本地 Ollama 接口即可在桌面和猫娘聊天喵~',
    configureHint: '去数据中心填写 API Key →',
    quickPrompts: ['给我打打气喵', '写代码卡住了怎么办', '帮我起个好听的变量名']
  },
  panel: {
    overview: '数据概览',
    projects: '项目成本',
    models: '模型与价表',
    report: '昨日日报',
    settings: '诊断与设置',
    refreshLocal: '刷新本机日志',
    loading: '正在扫描本机 Antigravity 数据…',
    exportCsv: '导出 CSV',
    searchProjects: '搜索项目名或会话标题…',
    catgirlComment: '星空猫娘点评',
    yesterdayMetrics: '昨日指标',
    yesterdayHourly: '昨日 24 小时用量曲线',
    bookEquivalents: '累计 Token 等量书目估算',
    diagnosticsTitle: '数据源与 Hook 诊断',
    preferencesTitle: '外观、行为与预算偏好',
    skinManagerTitle: '自定义换皮管理（skins/）',
    openSkinsFolder: '打开皮肤目录',
    refreshSkins: '刷新皮肤',
    chatSettingsTitle: '桌面闲聊接口配置（OpenAI 兼容 / Ollama）',
    testSound: '试听提示音'
  },
  actions: {
    idle: '摸鱼待机中',
    sleep: '打盹中 Zzz',
    wave: '你好喵',
    think: '思考中',
    typing: '写代码中',
    terminal: '执行命令',
    read: '查资料中',
    browse: '看网页中',
    summon: '子助手',
    wait: '等你确认',
    panic: '出错啦',
    cheer: '完成啦',
    drag: '拎起来啦'
  }
};

const EN: Translations = {
  appName: 'Starry Catgirl',
  tabs: {
    status: 'Status',
    chat: 'Chat',
    models: 'Models',
    settings: 'Settings'
  },
  currentTasks: 'Active Tasks',
  inProgress: (n) => `${n} running`,
  completedCount: (n) => `${n} done`,
  idleNow: 'Idle',
  idleShort: 'Idle',
  noTaskHint: 'Send a prompt in Antigravity to sync live status~',
  demoBtn: 'Demo',
  metrics: {
    cacheTitle: 'Cache Hit Rate',
    dailyTitle: 'Daily Budget',
    weeklyTitle: 'Weekly Budget',
    totalCache: (pct) => `All-time ${pct}%`,
    realtime: 'Live',
    today: 'Today',
    budgetDetail: 'Budget',
    tokenDetail: 'Tokens',
    projectCost: 'Projects',
    weeklyWindow: 'Weekly Custom Budget',
    todayEst: 'Today Est.',
    cacheHit: 'Cache Hit',
    todayBreakdown: 'In / Cache / Out',
    allTimeTotal: (c) => `Local Total (${c} sessions)`,
    viewAllProjects: (n) => `View all ${n} projects →`,
    scopeNotice: 'Reads local Antigravity logs only; costs are API-equivalent estimates, not official cloud quota or billing.'
  },
  chat: {
    placeholder: 'Chat with Catgirl… (Enter to send)',
    send: 'Send',
    clear: 'Clear',
    thinking: 'Thinking…',
    emptyHint: 'Configure your own OpenAI-compatible or local Ollama endpoint to chat right on your desktop~',
    configureHint: 'Configure API Key in Data Center →',
    quickPrompts: ['Cheer me up!', 'Stuck on a bug', 'Suggest a clean variable name']
  },
  panel: {
    overview: 'Overview',
    projects: 'Projects',
    models: 'Models & Prices',
    report: 'Daily Report',
    settings: 'Diagnostics & Settings',
    refreshLocal: 'Refresh Local Logs',
    loading: 'Scanning local Antigravity data…',
    exportCsv: 'Export CSV',
    searchProjects: 'Search project or conversation…',
    catgirlComment: 'Catgirl Commentary',
    yesterdayMetrics: 'Yesterday Summary',
    yesterdayHourly: 'Yesterday 24h Token Curve',
    bookEquivalents: 'Equivalent Books Read',
    diagnosticsTitle: 'Data Sources & Hook Diagnostics',
    preferencesTitle: 'Appearance, Behavior & Budget',
    skinManagerTitle: 'Custom Skins (skins/)',
    openSkinsFolder: 'Open Skins Folder',
    refreshSkins: 'Refresh Skins',
    chatSettingsTitle: 'Desktop Chat Endpoint (OpenAI-Compatible / Ollama)',
    testSound: 'Test Chime'
  },
  actions: {
    idle: 'Chilling',
    sleep: 'Napping Zzz',
    wave: 'Hello!',
    think: 'Thinking',
    typing: 'Coding',
    terminal: 'Running Cmd',
    read: 'Reading',
    browse: 'Browsing',
    summon: 'Subagent',
    wait: 'Waiting',
    panic: 'Error!',
    cheer: 'Done!',
    drag: 'Lifted!'
  }
};

export function getTranslations(lang: LanguageCode): Translations {
  return lang === 'en' ? EN : ZH_CN;
}
