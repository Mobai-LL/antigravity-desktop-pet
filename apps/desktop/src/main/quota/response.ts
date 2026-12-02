import type { QuotaGroup, QuotaPeriod, QuotaSnapshot, QuotaWindow } from '@agpet/core';

const bucketIds: Record<string, readonly [QuotaGroup, QuotaPeriod] | undefined> = {
  'gemini-5h': ['gemini', '5h'],
  'gemini-weekly': ['gemini', 'weekly'],
  '3p-5h': ['claudeGpt', '5h'],
  '3p-weekly': ['claudeGpt', 'weekly']
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function groupFor(value: unknown): QuotaGroup | undefined {
  switch (text(value)) {
    case 'gemini':
    case 'gemini models':
      return 'gemini';
    case '3p':
    case 'claude and gpt models':
    case 'claude / gpt':
      return 'claudeGpt';
    default:
      return undefined;
  }
}

function periodFor(value: unknown): QuotaPeriod | undefined {
  switch (text(value)) {
    case '5h':
    case 'short-term':
    case 'short_term':
      return '5h';
    case 'weekly':
    case 'long-term':
    case 'long_term':
      return 'weekly';
    default:
      return undefined;
  }
}

function readWindow(bucket: Record<string, unknown>): QuotaWindow | undefined {
  const fraction = bucket.remainingFraction ?? bucket.remaining_fraction;
  if (bucket.disabled === true || typeof fraction !== 'number' ||
      !Number.isFinite(fraction) || fraction < 0 || fraction > 1) return undefined;
  const reset = bucket.resetTime ?? bucket.reset_time;
  const resetAt = typeof reset === 'string' ? Date.parse(reset) : NaN;
  return { remainingFraction: fraction, resetAt: Number.isFinite(resetAt) ? resetAt : null };
}

export function parseQuotaResponse(payload: unknown): QuotaSnapshot {
  const envelope = record(payload);
  const root = record(envelope.response ?? envelope);
  const status = record(root.userStatus ?? root.user_status);
  const summary = record(root.quotaSummary ?? root.quota_summary ?? status.quotaSummary ?? status.quota_summary ?? root);
  const result: QuotaSnapshot = { gemini: {}, claudeGpt: {} };

  for (const item of list(summary.groups)) {
    const group = record(item);
    const family = groupFor(group.displayName ?? group.display_name ?? group.groupId ?? group.id);
    for (const raw of list(group.buckets ?? group.quotaBuckets ?? group.quota_buckets)) {
      const bucket = record(raw);
      const id = text(bucket.bucketId ?? bucket.bucket_id ?? bucket.id);
      const known = Object.hasOwn(bucketIds, id) ? bucketIds[id] : undefined;
      // A named but unrecognized bucket can be a separate model pool, such as Argon.
      const target = known?.[0] ?? (id ? undefined : family);
      const period = known?.[1] ?? periodFor(bucket.window ?? bucket.quotaBucketType);
      const window = readWindow(bucket);
      if (target && period && window) result[target][period] = window;
    }
  }

  // Legacy GetUserStatus has one quota per model. Only explicit shared bucket IDs
  // identify one of the two groups and periods we display.
  const models = record(status.cascadeModelConfigData ?? status.cascade_model_config_data);
  for (const raw of list(models.clientModelConfigs ?? models.client_model_configs)) {
    const model = record(raw);
    const bucket = record(model.quotaInfo ?? model.quota_info);
    const id = text(bucket.bucketId ?? bucket.bucket_id);
    const target = Object.hasOwn(bucketIds, id) ? bucketIds[id] : undefined;
    const window = readWindow(bucket);
    if (target && window) result[target[0]][target[1]] ??= window;
  }

  return result;
}
