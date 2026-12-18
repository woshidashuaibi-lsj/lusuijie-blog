const SCAN_MODEL = 'deepseek-v4.1-flash';
const PRO_MODEL = 'deepseek-v4-pro';

export async function completeChat(model: string, system: string, user: string): Promise<string> {
  const apiKey = process.env.MAOYAN_GATEWAY_API_KEY;
  if (!apiKey) throw new Error('未配置 MAOYAN_GATEWAY_API_KEY');
  const base = (process.env.MAOYAN_GATEWAY_BASE_URL || 'http://ai-gateway.maoyan.team').replace(/\/$/, '');
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`模型请求失败 ${res.status}`);
  const parsed = JSON.parse(raw) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = parsed.choices?.[0]?.message?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (Array.isArray(content)) {
    const text = content
      .map(part => (part && typeof part === 'object' && 'text' in part ? String((part as { text?: unknown }).text || '') : ''))
      .join('');
    if (text.trim()) return text;
  }
  throw new Error('模型没有返回正文');
}

export function scanModel(): string {
  return SCAN_MODEL;
}

export function proseModel(): string {
  return PRO_MODEL;
}
