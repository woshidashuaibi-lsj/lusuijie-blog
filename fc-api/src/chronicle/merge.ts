import { ScanError, extractJson } from './scan';

export interface MergeDecision {
  name: string;
  intoId: string | null;
}

export function mergePrompt(input: {
  fresh: { id: string; name: string; aliases: string[]; branch: string; lastChapterIndex: number }[];
  existing: { id: string; name: string; aliases: string[]; branch: string; lastChapterIndex: number }[];
}): { system: string; user: string } {
  const line = (person: { id: string; name: string; aliases: string[]; branch: string; lastChapterIndex: number }) =>
    `${person.id} | ${person.name} | ${person.aliases.join('、')} | ${person.branch} | 第${person.lastChapterIndex + 1}章`;
  return {
    system: [
      '你只判断这些人是不是同一个人。输出 JSON，不要解释。',
      'intoId 必须是已有人物的 id，或 null 表示保持独立。',
      '不能因为同姓就把两个人并在一起。',
    ].join('\n'),
    user: [
      '新出现的人：',
      input.fresh.map(line).join('\n') || '无',
      '已有的人：',
      input.existing.map(line).join('\n') || '无',
      '返回 {"merges":[{"name":"","intoId":null}]}',
    ].join('\n'),
  };
}

export function parseMerge(raw: string, allowedIds: Set<string>): MergeDecision[] {
  let parsed: { merges?: unknown };
  try {
    parsed = JSON.parse(extractJson(raw)) as { merges?: unknown };
  } catch {
    throw new ScanError('人物合并没有返回 JSON');
  }
  if (!Array.isArray(parsed.merges)) return [];
  const decisions: MergeDecision[] = [];
  for (const item of parsed.merges) {
    if (!item || typeof item !== 'object') continue;
    const source = item as { name?: unknown; intoId?: unknown };
    const name = typeof source.name === 'string' ? source.name.trim() : '';
    if (!name) continue;
    if (source.intoId == null || source.intoId === '') {
      decisions.push({ name, intoId: null });
      continue;
    }
    const intoId = String(source.intoId);
    if (!allowedIds.has(intoId)) throw new ScanError('合并指向了不存在的人物');
    decisions.push({ name, intoId });
  }
  return decisions;
}
