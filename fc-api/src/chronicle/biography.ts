import { ScanError, extractJson } from './scan';

export interface BioEvent {
  id: string;
  chapterIndex: number;
  chapterTitle: string;
  summary: string;
  quote: string;
  timeLabel: string;
  place: string;
}

export interface BioSection {
  eventId: string;
  text: string;
}

export function biographyPrompt(name: string, events: BioEvent[]): { system: string; user: string } {
  const lines = events.map(event => {
    const when = event.timeLabel || `第${event.chapterIndex + 1}章`;
    return `${event.id} | ${when} | ${event.place} | ${event.summary} | ${event.quote}`;
  });
  return {
    system: [
      '你根据给定事件写这个人的生平。只输出 JSON，不要解释。',
      '每一段叙述对应一个 eventId，按事件顺序写。',
      '不要编造事件里没有的年份、死因和辈分。',
      'timeLabel 为空时只写第几章，不编造年月。',
    ].join('\n'),
    user: [`人物：${name}`, '事件：', lines.join('\n'), '返回 {"sections":[{"eventId":"","text":""}]}'].join('\n'),
  };
}

export function parseBiography(raw: string, eventIds: Set<string>): BioSection[] {
  let parsed: { sections?: unknown };
  try {
    parsed = JSON.parse(extractJson(raw)) as { sections?: unknown };
  } catch {
    throw new ScanError('生平没有返回 JSON');
  }
  if (!Array.isArray(parsed.sections)) return [];
  const sections: BioSection[] = [];
  for (const item of parsed.sections) {
    if (!item || typeof item !== 'object') continue;
    const source = item as { eventId?: unknown; text?: unknown };
    const eventId = typeof source.eventId === 'string' ? source.eventId : '';
    const text = typeof source.text === 'string' ? source.text.trim() : '';
    if (!eventId || !text || !eventIds.has(eventId)) continue;
    sections.push({ eventId, text });
  }
  return sections;
}

export function coverageLine(input: {
  chapterCount: number;
  scannedThrough: number;
  aheadChapters: number[];
  bioThrough: number;
  lastSeen: number;
}): string {
  const lastChapter = input.chapterCount - 1;
  const covered = lastChapter >= 0 && input.scannedThrough >= lastChapter && input.bioThrough >= input.lastSeen;
  if (covered) return '已覆盖全书';
  const reached = input.scannedThrough < 0 ? 0 : input.scannedThrough + 1;
  const ahead = [...new Set(input.aheadChapters.filter(index => index > input.scannedThrough))]
    .sort((a, b) => a - b)
    .map(index => index + 1);
  const prefix = `全书读到第 ${reached} 章`;
  if (ahead.length === 0) return prefix;
  return `${prefix}，已提前读过第 ${ahead.join('、')} 章`;
}
