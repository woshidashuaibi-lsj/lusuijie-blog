export interface ChapterScan {
  chapterIndex: number;
  partIndex: number;
  partCount: number;
  done: boolean;
}

export function markNextPart(parts: ChapterScan[]): {
  parts: ChapterScan[];
  scannedThrough: number;
  complete: boolean;
} {
  const next = parts.map(part => ({ ...part }));
  const target = next.find(part => !part.done);
  if (target) target.done = true;
  return {
    parts: next,
    scannedThrough: sequentialThrough(next),
    complete: next.every(part => part.done),
  };
}

export function sequentialThrough(parts: ChapterScan[]): number {
  const chapters = [...new Set(parts.map(part => part.chapterIndex))].sort((a, b) => a - b);
  let through = -1;
  for (const chapterIndex of chapters) {
    const rows = parts.filter(part => part.chapterIndex === chapterIndex);
    if (rows.length === 0 || rows.some(part => !part.done)) break;
    through = chapterIndex;
  }
  return through;
}
