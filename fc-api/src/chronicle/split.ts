export interface ChapterPart {
  chapterIndex: number;
  partIndex: number;
  partCount: number;
  title: string;
  content: string;
}

const CHAPTER_HEADING = /^第[0-9零一二三四五六七八九十百千两]+章[^\n]*$/gm;
const PART_SIZE = 6000;
const OVERLAP = 200;

export function splitBookText(text: string): ChapterPart[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];
  return splitIntoChapters(normalized).flatMap((chapter, chapterIndex) =>
    splitParts(chapter.title, chapter.content, chapterIndex)
  );
}

function splitIntoChapters(text: string): { title: string; content: string }[] {
  const headings = [...text.matchAll(CHAPTER_HEADING)];
  if (headings.length === 0) {
    return text
      .split(/\n\n+/)
      .map(block => block.trim())
      .filter(Boolean)
      .map((content, index) => ({ title: `第 ${index + 1} 章`, content }));
  }
  return headings.map((heading, index) => {
    const start = (heading.index ?? 0) + heading[0].length;
    const end = index + 1 < headings.length ? headings[index + 1].index ?? text.length : text.length;
    return { title: heading[0].trim(), content: text.slice(start, end).trim() };
  });
}

function splitParts(title: string, content: string, chapterIndex: number): ChapterPart[] {
  const chars = Array.from(content);
  if (chars.length <= PART_SIZE) {
    return [{ chapterIndex, partIndex: 0, partCount: 1, title, content }];
  }
  const parts: string[] = [];
  let start = 0;
  while (start < chars.length) {
    const end = Math.min(start + PART_SIZE, chars.length);
    parts.push(chars.slice(start, end).join(''));
    if (end === chars.length) break;
    start = end - OVERLAP;
  }
  return parts.map((part, partIndex) => ({
    chapterIndex,
    partIndex,
    partCount: parts.length,
    title,
    content: part,
  }));
}
