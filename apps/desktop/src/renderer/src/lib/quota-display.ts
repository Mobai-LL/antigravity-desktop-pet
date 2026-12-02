import type { AppSettings, QuotaPeriod, QuotaSnapshot, QuotaWindow } from '@agpet/core';

function percentage(window: QuotaWindow | undefined): string {
  if (!window) return '—';
  const value = window.remainingFraction * 100;
  const rounded = Math.round(value);
  if (value > 0 && rounded === 0) return '<1%';
  if (value < 100 && rounded === 100) return '>99%';
  return `${rounded}%`;
}

export function describeOrbQuota(
  name: string,
  group: QuotaSnapshot[keyof QuotaSnapshot] | undefined,
  selected: QuotaPeriod,
  language: AppSettings['language']
): { percent: number; label: string; title: string } {
  const english = language === 'en';
  const labels = english ? { '5h': '5-hour', weekly: 'Weekly' } : { '5h': '5 小时', weekly: '周额度' };
  const dateFormat = new Intl.DateTimeFormat(english ? 'en' : 'zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
  const describe = (period: QuotaPeriod) => {
    const window = group?.[period];
    const remaining = window ? percentage(window) : english ? 'Unavailable' : '暂无数据';
    const reset = window?.resetAt != null
      ? ` · ${english ? 'Resets' : '重置于'} ${dateFormat.format(window.resetAt)}`
      : '';
    return `${labels[period]} · ${remaining}${reset}`;
  };
  const window = group?.[selected];
  return {
    percent: (window?.remainingFraction ?? 0) * 100,
    label: percentage(window),
    title: [
      `${name} · ${labels[selected]}`,
      describe('5h'),
      describe('weekly'),
      english ? 'Click to switch quota window' : '点击切换额度窗口'
    ].join('\n')
  };
}
