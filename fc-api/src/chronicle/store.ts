import { randomUUID } from 'node:crypto';
import { markNextPart, type ChapterScan } from './progress';
import { splitBookText } from './split';

export type QueryFn = (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

export interface Identity {
  userId: string | null;
  deviceId: string | null;
}

export interface BookSummary {
  id: string;
  title: string;
  status: string;
  chapterCount: number;
  scannedThrough: number;
}

export interface BookChapter {
  id: string;
  chapterIndex: number;
  partIndex: number;
  partCount: number;
  title: string;
  content: string;
  scanStatus: string;
}

export interface BookDetail extends BookSummary {
  chapters: BookChapter[];
}

export interface ChronicleStore {
  createBook(input: {
    title: string;
    text: string;
    userId: string | null;
    deviceId: string | null;
  }): Promise<{ bookId: string; chapterCount: number }>;
  listBooks(identity: Identity): Promise<BookSummary[]>;
  getBook(bookId: string, identity: Identity): Promise<BookDetail | null>;
  advanceRunningJobs(): Promise<number>;
}

function text(value: unknown): string {
  return String(value);
}

function num(value: unknown): number {
  return Number(value);
}

function toSummary(row: Record<string, unknown>): BookSummary {
  return {
    id: text(row.id),
    title: text(row.title),
    status: text(row.status),
    chapterCount: num(row.chapter_count),
    scannedThrough: num(row.scanned_through),
  };
}

const CHAPTER_SQL = `select id, book_id, chapter_index, part_index, part_count, title, content, scan_status
  from chronicle_chapters
  where book_id = $1
  order by chapter_index, part_index`;

function byChapterOrder(a: Record<string, unknown>, b: Record<string, unknown>): number {
  return num(a.chapter_index) - num(b.chapter_index) || num(a.part_index) - num(b.part_index);
}

export function createChronicleStore(query: QueryFn): ChronicleStore {
  return {
    async createBook(input) {
      const parts = splitBookText(input.text);
      const chapterCount = new Set(parts.map(part => part.chapterIndex)).size;
      const bookId = randomUUID();
      await query(
        `insert into chronicle_books (id, owner_user_id, owner_device_id, title, status, chapter_count, scanned_through)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [bookId, input.userId, input.deviceId, input.title, 'reading', chapterCount, -1]
      );
      const batchSize = 40;
      for (let offset = 0; offset < parts.length; offset += batchSize) {
        const batch = parts.slice(offset, offset + batchSize);
        const values: string[] = [];
        const params: unknown[] = [];
        batch.forEach((part, index) => {
          const base = index * 8;
          values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`);
          params.push(
            randomUUID(),
            bookId,
            part.chapterIndex,
            part.partIndex,
            part.partCount,
            part.title,
            part.content,
            'pending',
          );
        });
        await query(
          `insert into chronicle_chapters (id, book_id, chapter_index, part_index, part_count, title, content, scan_status)
           values ${values.join(', ')}`,
          params,
        );
      }
      await query(
        `insert into chronicle_jobs (book_id, cursor_chapter_index, cursor_part_index, status)
         values ($1, $2, $3, $4)`,
        [bookId, 0, 0, 'running']
      );
      return { bookId, chapterCount };
    },

    async listBooks(identity) {
      const result = await query(
        `select id, title, status, chapter_count, scanned_through
         from chronicle_books
         where owner_user_id = $1 or owner_device_id = $2`,
        [identity.userId, identity.deviceId]
      );
      return result.rows.map(toSummary);
    },

    async getBook(bookId, identity) {
      const result = await query(
        `select id, title, status, chapter_count, scanned_through
         from chronicle_books
         where id = $1 and (owner_user_id = $2 or owner_device_id = $3)`,
        [bookId, identity.userId, identity.deviceId]
      );
      const row = result.rows[0];
      if (!row) return null;
      const chapters = await query(CHAPTER_SQL, [bookId]);
      return {
        ...toSummary(row),
        chapters: chapters.rows.map(chapter => ({
          id: text(chapter.id),
          chapterIndex: num(chapter.chapter_index),
          partIndex: num(chapter.part_index),
          partCount: num(chapter.part_count),
          title: text(chapter.title),
          content: text(chapter.content),
          scanStatus: text(chapter.scan_status),
        })),
      };
    },

    async advanceRunningJobs() {
      const running = await query(
        `select book_id, cursor_chapter_index, cursor_part_index, status
         from chronicle_jobs
         where status = 'running'`
      );
      let advanced = 0;
      for (const job of running.rows) {
        const bookId = text(job.book_id);
        const loaded = await query(CHAPTER_SQL, [bookId]);
        const rows = [...loaded.rows].sort(byChapterOrder);
        const scans: ChapterScan[] = rows.map(row => ({
          chapterIndex: num(row.chapter_index),
          partIndex: num(row.part_index),
          partCount: num(row.part_count),
          done: row.scan_status === 'done',
        }));
        const step = markNextPart(scans);
        let cursorChapter = num(job.cursor_chapter_index);
        let cursorPart = num(job.cursor_part_index);
        for (let i = 0; i < step.parts.length; i += 1) {
          const next = step.parts[i];
          const previous = scans[i];
          if (next.done && !previous.done) {
            cursorChapter = next.chapterIndex;
            cursorPart = next.partIndex;
            await query(`update chronicle_chapters set scan_status = $1 where id = $2`, ['done', rows[i].id]);
          }
        }
        await query(`update chronicle_books set scanned_through = $1, status = $2 where id = $3`, [
          step.scannedThrough,
          step.complete ? 'complete' : 'reading',
          bookId,
        ]);
        await query(
          `update chronicle_jobs set status = $1, cursor_chapter_index = $2, cursor_part_index = $3 where book_id = $4`,
          [step.complete ? 'complete' : 'running', cursorChapter, cursorPart, bookId]
        );
        advanced += 1;
      }
      return advanced;
    },
  };
}
