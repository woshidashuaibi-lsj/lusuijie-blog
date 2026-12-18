export class ScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanError';
  }
}

export interface CardPerson {
  name: string;
  aliases: string[];
  branch: string;
  generation: string;
  roleLine: string;
}

export interface CardEvent {
  summary: string;
  quote: string;
  timeLabel: string;
  place: string;
  people: string[];
  thread: string;
}

export interface CardKinship {
  from: string;
  to: string;
  relation: 'parent' | 'spouse' | 'sibling' | 'adopted';
  quote: string;
  certain: boolean;
}

export interface ChapterCard {
  people: CardPerson[];
  events: CardEvent[];
  kinship: CardKinship[];
}

const RELATIONS = new Set(['parent', 'spouse', 'sibling', 'adopted']);

export function chapterCardPrompt(input: {
  title: string;
  content: string;
  known: { name: string; aliases: string[] }[];
}): { system: string; user: string } {
  const known = input.known
    .slice(0, 200)
    .map(person => (person.aliases.length ? `${person.name}（别名：${person.aliases.join('、')}）` : person.name))
    .join('\n');
  return {
    system: [
      '你只根据给定章节正文抽取信息，输出一个 JSON 对象，不要写解释。',
      '不要补写正文里没有的出生、死亡、年份和辈分。',
      'quote 必须是正文里连续出现的原文，不能改字，不能用省略号。',
      'people.name 必须是正文里出现过的人名。',
      'relation 只能是 parent、spouse、sibling、adopted。parent 表示 from 是 to 的父母。',
      'certain 为 false 表示正文没有写死。',
      '没有信息时对应数组留空。',
    ].join('\n'),
    user: [
      `章节：${input.title}`,
      known ? `已确认的人：\n${known}` : '已确认的人：无',
      '正文：',
      input.content,
      '按这个形状返回：{"people":[{"name":"","aliases":[],"branch":"","generation":"","roleLine":""}],"events":[{"summary":"","quote":"","timeLabel":"","place":"","people":[],"thread":""}],"kinship":[{"from":"","to":"","relation":"parent","quote":"","certain":true}]}',
    ].join('\n'),
  };
}

export function parseChapterCard(raw: string, content: string, previousQuotes: string[] = []): ChapterCard {
  let parsed: { people?: unknown; events?: unknown; kinship?: unknown };
  try {
    parsed = JSON.parse(extractJson(raw)) as { people?: unknown; events?: unknown; kinship?: unknown };
  } catch {
    throw new ScanError('模型没有返回 JSON');
  }
  const people = asArray(parsed.people).map(readPerson).filter((person): person is CardPerson => person !== null);
  for (const person of people) {
    if (!content.includes(person.name)) throw new ScanError(`人名不在正文中：${person.name}`);
    person.aliases = person.aliases.filter(alias => alias !== person.name && content.includes(alias));
  }
  const names = new Set(people.map(person => person.name));
  const seenQuotes = new Set(previousQuotes);
  const events: CardEvent[] = [];
  for (const item of asArray(parsed.events)) {
    const event = readEvent(item);
    if (!event || seenQuotes.has(event.quote) || !content.includes(event.quote)) {
      if (event && !content.includes(event.quote)) throw new ScanError('事件原文不在正文中');
      continue;
    }
    if (event.people.some(name => !names.has(name) && !content.includes(name))) {
      throw new ScanError('事件里的人名不在正文中');
    }
    seenQuotes.add(event.quote);
    events.push(event);
  }
  const kinship: CardKinship[] = [];
  for (const item of asArray(parsed.kinship)) {
    const edge = readKinship(item);
    if (!edge) continue;
    if (!content.includes(edge.from) || !content.includes(edge.to) || !content.includes(edge.quote)) {
      throw new ScanError('亲属原文不在正文中');
    }
    kinship.push(edge);
  }
  return { people, events, kinship };
}

export function extractJson(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : raw;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new ScanError('模型没有返回 JSON');
  return body.slice(start, end + 1);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readString(source: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string') return value.trim();
  }
  return '';
}

function readPerson(value: unknown): CardPerson | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const name = readString(source, 'name');
  if (!name) return null;
  const aliases = Array.isArray(source.aliases) ? source.aliases.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean) : [];
  return {
    name,
    aliases,
    branch: readString(source, 'branch'),
    generation: readString(source, 'generation'),
    roleLine: readString(source, 'roleLine', 'role_line'),
  };
}

function readEvent(value: unknown): CardEvent | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const quote = readString(source, 'quote');
  const summary = readString(source, 'summary');
  if (!quote || !summary) return null;
  const people = Array.isArray(source.people) ? source.people.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean) : [];
  return {
    summary,
    quote,
    timeLabel: readString(source, 'timeLabel', 'time_label'),
    place: readString(source, 'place'),
    people,
    thread: readString(source, 'thread', 'thread_label'),
  };
}

function readKinship(value: unknown): CardKinship | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  const relation = readString(source, 'relation');
  const from = readString(source, 'from');
  const to = readString(source, 'to');
  const quote = readString(source, 'quote');
  if (!from || !to || !quote || !RELATIONS.has(relation)) return null;
  return {
    from,
    to,
    relation: relation as CardKinship['relation'],
    quote,
    certain: source.certain !== false,
  };
}
