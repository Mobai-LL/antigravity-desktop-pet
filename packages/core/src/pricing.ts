import type { CurrencyCode, ModelPriceEntry } from './types.js';

/**
 * Default API-equivalent pricing table (USD per 1M tokens).
 * Used purely for local cost estimation — does NOT represent subscription billing.
 */
export const DEFAULT_MODEL_PRICES: ModelPriceEntry[] = [
  {
    id: 'claude-opus',
    match: '^claude-opus',
    label: 'Claude Opus 系列',
    input: 15.0,
    cacheRead: 1.5,
    output: 75.0
  },
  {
    id: 'claude-sonnet',
    match: '^claude-sonnet',
    label: 'Claude Sonnet 系列',
    input: 3.0,
    cacheRead: 0.3,
    output: 15.0
  },
  {
    id: 'claude-haiku',
    match: '^claude-haiku',
    label: 'Claude Haiku 系列',
    input: 0.8,
    cacheRead: 0.08,
    output: 4.0
  },
  {
    id: 'gemini-4-neon',
    match: '^gemini-4',
    label: 'Gemini 4 系列',
    input: 2.5,
    cacheRead: 0.25,
    output: 12.0
  },
  {
    id: 'gemini-3-pro',
    match: '^gemini-3.*pro',
    label: 'Gemini 3 Pro',
    input: 2.0,
    cacheRead: 0.2,
    output: 12.0
  },
  {
    id: 'gemini-3-flash',
    match: '^gemini-3.*flash',
    label: 'Gemini 3 Flash',
    input: 0.3,
    cacheRead: 0.03,
    output: 2.5
  },
  {
    id: 'gemini-2-5-pro',
    match: '^gemini-2\\.5.*pro',
    label: 'Gemini 2.5 Pro',
    input: 1.25,
    cacheRead: 0.125,
    output: 10.0
  },
  {
    id: 'gemini-2-5-flash',
    match: '^gemini-2\\.5.*flash',
    label: 'Gemini 2.5 Flash',
    input: 0.15,
    cacheRead: 0.015,
    output: 0.6
  },
  {
    id: 'gpt-series',
    match: '^gpt-',
    label: 'GPT 系列',
    input: 2.5,
    cacheRead: 0.25,
    output: 10.0
  }
];

export const FALLBACK_PRICE = {
  input: 2.0,
  cacheRead: 0.2,
  output: 10.0
};

export function resolveModelPrice(
  model: string,
  customPrices?: Record<string, { input: number; cacheRead: number; output: number }>
): { input: number; cacheRead: number; output: number } {
  if (customPrices && customPrices[model]) {
    return customPrices[model];
  }
  const lower = (model || '').toLowerCase();
  for (const entry of DEFAULT_MODEL_PRICES) {
    if (new RegExp(entry.match, 'i').test(lower)) {
      if (customPrices && customPrices[entry.id]) {
        return customPrices[entry.id];
      }
      return {
        input: entry.input,
        cacheRead: entry.cacheRead,
        output: entry.output
      };
    }
  }
  return FALLBACK_PRICE;
}

export function calculateCostUsd(
  model: string,
  inputTokens: number,
  cacheReadTokens: number,
  outputTokens: number,
  customPrices?: Record<string, { input: number; cacheRead: number; output: number }>
): number {
  const price = resolveModelPrice(model, customPrices);
  const cost =
    (inputTokens * price.input +
      cacheReadTokens * price.cacheRead +
      outputTokens * price.output) /
    1_000_000;
  return Number.isFinite(cost) ? cost : 0;
}

export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
  return String(Math.round(n));
}

export function formatCurrency(
  usd: number,
  currency: CurrencyCode,
  exchangeRate: number
): string {
  const safeUsd = Number.isFinite(usd) && usd > 0 ? usd : 0;
  if (currency === 'CNY') {
    const val = safeUsd * (exchangeRate > 0 ? exchangeRate : 7.25);
    return `¥${val < 10 ? val.toFixed(2) : val.toFixed(1)}`;
  }
  return `$${safeUsd < 10 ? safeUsd.toFixed(2) : safeUsd.toFixed(1)}`;
}
