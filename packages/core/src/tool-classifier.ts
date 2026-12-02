import type { AgSource, PetAction, ToolCategory } from './types.js';

interface ToolRule {
  category: ToolCategory;
  pattern: RegExp;
}

const TOOL_RULES: ToolRule[] = [
  {
    category: 'write',
    pattern: /^(write_to_file|write_file|edit_file|replace_file_content|multi_replace_file_content)$/i
  },
  {
    category: 'command',
    pattern: /^(run_command|manage_task|schedule)$/i
  },
  {
    category: 'read',
    pattern: /^(view_file|read_file|list_dir|find_by_name|grep_search|search_web|read_url_content|read_resource|list_resources)$/i
  },
  {
    category: 'browse',
    pattern: /^browser_/i
  },
  {
    category: 'agent',
    pattern: /^(invoke_subagent|define_subagent|send_message|manage_subagents|swarm|run_workflow)$/i
  },
  {
    category: 'ask',
    pattern: /^(ask_question|ask_permission)$/i
  }
];

export function classifyTool(toolName: string): ToolCategory {
  const normalized = toolName.trim();
  for (const rule of TOOL_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.category;
    }
  }
  return 'other';
}

export function toolCategoryToAction(category: ToolCategory): PetAction {
  switch (category) {
    case 'write':
      return 'typing';
    case 'command':
      return 'terminal';
    case 'read':
      return 'read';
    case 'browse':
      return 'browse';
    case 'agent':
      return 'summon';
    case 'ask':
      return 'wait';
    case 'other':
    default:
      return 'think';
  }
}

export function toolCategoryLabel(category: ToolCategory): string {
  switch (category) {
    case 'write':
      return '写代码中';
    case 'command':
      return '运行命令';
    case 'read':
      return '查资料中';
    case 'browse':
      return '浏览网页';
    case 'agent':
      return '召唤子助手';
    case 'ask':
      return '等你确认喵';
    case 'other':
    default:
      return '处理任务中';
  }
}

export function inferSourceFromTranscriptPath(transcriptPath?: string): AgSource {
  if (!transcriptPath) return 'unknown';
  const norm = transcriptPath.replace(/\\/g, '/').toLowerCase();
  if (norm.includes('/antigravity-cli/')) return 'cli';
  if (norm.includes('/antigravity-ide/')) return 'ide';
  if (norm.includes('/antigravity/')) return 'app';
  return 'unknown';
}
