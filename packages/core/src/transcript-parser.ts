import type { AgSource, TranscriptLiveTail, TranscriptResponseRecord } from './types.js';

export interface ParsedTranscriptChunk {
  records: TranscriptResponseRecord[];
  fallbackTitle?: string;
  latestTail?: TranscriptLiveTail;
  consumedBytes: number;
}

function cleanUserPromptToTitle(content: string): string | undefined {
  const cleaned = content
    .replace(/<USER_REQUEST>/gi, '')
    .replace(/<\/USER_REQUEST>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > 36 ? cleaned.slice(0, 36) + '…' : cleaned;
}

function extractBriefFromArgs(args: unknown): string | undefined {
  if (!args || typeof args !== 'object') return undefined;
  const a = args as Record<string, unknown>;
  for (const key of ['toolSummary', 'CommandLine', 'query', 'TargetFile', 'Path', 'AbsolutePath', 'Url']) {
    const v = a[key];
    if (typeof v === 'string' && v.trim()) {
      const clean = v.trim().replace(/\s+/g, ' ');
      return clean.length > 80 ? clean.slice(0, 80) + '…' : clean;
    }
  }
  return undefined;
}

/**
 * Incrementally parses UTF-8 bytes from a transcript.jsonl file.
 * Only processes complete newline-terminated lines so concurrent writes never break JSON parsing.
 */
export function parseTranscriptChunk(
  buffer: Buffer,
  conversationId: string,
  source: AgSource
): ParsedTranscriptChunk {
  const lastNewline = buffer.lastIndexOf(0x0a); // '\n'
  if (lastNewline < 0) {
    return { records: [], consumedBytes: 0 };
  }

  const completeSlice = buffer.subarray(0, lastNewline + 1).toString('utf8');
  const lines = completeSlice.split(/\r?\n/);
  const records: TranscriptResponseRecord[] = [];
  let fallbackTitle: string | undefined;
  let latestTail: TranscriptLiveTail | undefined;
  let lastToolInChunk: { toolName: string; toolBrief?: string } | undefined;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      continue;
    }

    const stepType = typeof obj.type === 'string' ? obj.type : '';
    const status = typeof obj.status === 'string' ? obj.status : '';
    const stepIndex =
      typeof obj.step_index === 'number' && Number.isFinite(obj.step_index)
        ? obj.step_index
        : records.length;
    const createdAt =
      typeof obj.created_at === 'string' && !Number.isNaN(Date.parse(obj.created_at))
        ? Date.parse(obj.created_at)
        : Date.now();

    if (
      !fallbackTitle &&
      stepType === 'USER_INPUT' &&
      typeof obj.content === 'string'
    ) {
      fallbackTitle = cleanUserPromptToTitle(obj.content);
    }

    // Track latest meaningful step for sub-second Hook-free live status sync
    if (
      stepType === 'USER_INPUT' ||
      stepType === 'PLANNER_RESPONSE' ||
      stepType === 'GENERIC' ||
      stepType === 'ERROR_MESSAGE'
    ) {
      const rawTools = Array.isArray(obj.tool_calls) ? obj.tool_calls : [];
      // Prefer substantive tools (write/edit/read/command/etc.) over internal progress helpers
      // like update_focus / update_steps when Antigravity emits them in the same parallel batch.
      const META_TOOLS = new Set(['update_focus', 'update_steps']);
      const validTools = rawTools.filter(
        (t): t is { name: string; args?: unknown } =>
          Boolean(t && typeof t === 'object' && typeof (t as { name?: unknown }).name === 'string')
      );
      const pickedTool =
        validTools.find((t) => !META_TOOLS.has(t.name.trim().toLowerCase())) ?? validTools[0];
      const toolName = pickedTool ? pickedTool.name : undefined;
      const toolBrief = pickedTool ? extractBriefFromArgs(pickedTool.args) : undefined;
      const errText =
        typeof obj.error === 'string' && obj.error.trim()
          ? obj.error.trim().slice(0, 160)
          : undefined;

      if (stepType === 'PLANNER_RESPONSE' && toolName) {
        lastToolInChunk = { toolName, toolBrief };
      } else if (stepType === 'USER_INPUT' || stepType === 'ERROR_MESSAGE' || (stepType === 'PLANNER_RESPONSE' && !toolName)) {
        lastToolInChunk = undefined;
      }

      // If a fast tool (e.g. read_file / edit_file) started and returned GENERIC inside the same
      // 750ms poll chunk, preserve its toolName on the GENERIC tail so the pet plays read/typing!
      const effectiveToolName =
        stepType === 'GENERIC' && !toolName ? lastToolInChunk?.toolName : toolName;
      const effectiveToolBrief =
        stepType === 'GENERIC' && !toolName ? lastToolInChunk?.toolBrief : toolBrief;

      latestTail = {
        conversationId,
        source,
        stepIndex,
        stepType,
        status,
        model: typeof obj.model === 'string' && obj.model.trim() ? obj.model.trim() : undefined,
        toolName: effectiveToolName,
        toolBrief: effectiveToolBrief,
        error: errText,
        ts: createdAt
      };
    }

    if (stepType !== 'PLANNER_RESPONSE') continue;

    const inputTokens =
      typeof obj.input_tokens === 'number' && obj.input_tokens >= 0
        ? obj.input_tokens
        : 0;
    const cacheReadTokens =
      typeof obj.cache_read_tokens === 'number' && obj.cache_read_tokens >= 0
        ? obj.cache_read_tokens
        : 0;
    const outputTokens =
      typeof obj.output_tokens === 'number' && obj.output_tokens >= 0
        ? obj.output_tokens
        : 0;

    const rawTools = Array.isArray(obj.tool_calls) ? obj.tool_calls : [];
    const toolNames: string[] = [];
    for (const tc of rawTools) {
      if (tc && typeof tc === 'object' && typeof (tc as { name?: unknown }).name === 'string') {
        toolNames.push((tc as { name: string }).name);
      }
    }

    const model =
      typeof obj.model === 'string' && obj.model.trim().length > 0
        ? obj.model.trim()
        : 'Unknown';

    records.push({
      conversationId,
      stepIndex,
      createdAt,
      model,
      inputTokens,
      cacheReadTokens,
      outputTokens,
      toolNames,
      source
    });
  }

  return {
    records,
    fallbackTitle,
    latestTail,
    consumedBytes: lastNewline + 1
  };
}
