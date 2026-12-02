import type { ChatConfig, ChatMessage } from '@agpet/core';

export async function sendChatCompletion(
  config: ChatConfig,
  history: ChatMessage[]
): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const baseUrl = (config.baseUrl || '').trim().replace(/\/+$/, '');
  const apiKey = (config.apiKey || '').trim();
  const model = (config.model || '').trim();

  if (!baseUrl || !model) {
    return { ok: false, error: '请先在设置里填好 API 地址和模型名称喵~' };
  }
  if (!apiKey && !baseUrl.includes('127.0.0.1') && !baseUrl.includes('localhost')) {
    return { ok: false, error: '请先在设置里填写你的 API Key（仅存在本机）喵~' };
  }

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const messages = [
    ...(config.systemPrompt?.trim()
      ? [{ role: 'system', content: config.systemPrompt.trim() }]
      : []),
    ...history.slice(-14).map((m) => ({ role: m.role, content: m.content }))
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7
      }),
      signal: controller.signal
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        error: `接口返回 HTTP ${res.status}${errText ? `: ${errText.slice(0, 120)}` : ''}`
      };
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = json.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return { ok: false, error: '模型返回为空喵~' };
    }
    return { ok: true, reply };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: msg.includes('abort') ? '请求超时了（30秒）喵~' : `连接失败：${msg.slice(0, 100)}`
    };
  } finally {
    clearTimeout(timer);
  }
}
