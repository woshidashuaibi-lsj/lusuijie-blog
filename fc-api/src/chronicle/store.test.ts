import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChronicleStore } from './store';

type Row = Record<string, unknown>;

function memoryQuery(options?: { reverseChapters?: boolean }) {
  const books: Row[] = [];
  const chapters: Row[] = [];
  const jobs: Row[] = [];

  return async (sql: string, params: unknown[] = []) => {
    const q = sql.toLowerCase();
    if (q.includes('insert into chronicle_books')) {
      books.push({
        id: params[0],
        owner_user_id: params[1],
        owner_device_id: params[2],
        title: params[3],
        status: params[4],
        chapter_count: params[5],
        scanned_through: params[6],
      });
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_chapters')) {
      chapters.push({
        id: params[0],
        book_id: params[1],
        chapter_index: params[2],
        part_index: params[3],
        part_count: params[4],
        title: params[5],
        content: params[6],
        scan_status: params[7],
      });
      return { rows: [] };
    }
    if (q.includes('insert into chronicle_jobs')) {
      jobs.push({
        book_id: params[0],
        cursor_chapter_index: params[1],
        cursor_part_index: params[2],
        status: params[3],
      });
      return { rows: [] };
    }
    if (q.includes('update chronicle_chapters') && q.includes('scan_status')) {
      const chapter = chapters.find(row => row.id === params[1]);
      if (!chapter) throw new Error('chapter not found');
      chapter.scan_status = params[0];
      return { rows: [] };
    }
    if (q.includes('update chronicle_books') && q.includes('scanned_through')) {
      const book = books.find(row => row.id === params[2]);
      if (!book) throw new Error('book not found');
      book.scanned_through = params[0];
      book.status = params[1];
      return { rows: [] };
    }
    if (q.includes('update chronicle_jobs')) {
      const job = jobs.find(row => row.book_id === params[3]);
      if (!job) throw new Error('job not found');
      job.status = params[0];
      job.cursor_chapter_index = params[1];
      job.cursor_part_index = params[2];
      return { rows: [] };
    }
    if (q.includes('from chronicle_jobs')) {
      return { rows: jobs.filter(row => row.status === 'running').map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_chapters')) {
      const rows = chapters.filter(row => row.book_id === params[0]);
      rows.sort((a, b) =>
        options?.reverseChapters
          ? Number(b.chapter_index) - Number(a.chapter_index) || Number(a.part_index) - Number(b.part_index)
          : Number(a.chapter_index) - Number(b.chapter_index) || Number(a.part_index) - Number(b.part_index)
      );
      return { rows: rows.map(row => ({ ...row })) };
    }
    if (q.includes('from chronicle_books')) {
      const owned = (row: Row, userId: unknown, deviceId: unknown) =>
        (userId != null && row.owner_user_id === userId) || (deviceId != null && row.owner_device_id === deviceId);
      const matched = q.includes('where id')
        ? books.filter(row => row.id === params[0] && owned(row, params[1], params[2]))
        : books.filter(row => owned(row, params[0], params[1]));
      return { rows: matched.map(row => ({ ...row })) };
    }
    throw new Error(`unsupported sql: ${sql}`);
  };
}

test('创建的书只对同一设备可见，并按段推进', async () => {
  const store = createChronicleStore(memoryQuery());
  const created = await store.createBook({
    title: '短书',
    text: `第1章 长章\n${'字'.repeat(6001)}\n\n第2章 尾\n完。`,
    userId: null,
    deviceId: 'device-a',
  });
  assert.equal(created.chapterCount, 2);
  assert.deepEqual(await store.listBooks({ userId: null, deviceId: 'device-b' }), []);
  const mine = await store.listBooks({ userId: null, deviceId: 'device-a' });
  assert.equal(mine.length, 1);
  assert.equal(mine[0].scannedThrough, -1);

  await store.advanceRunningJobs();
  await store.advanceRunningJobs();
  const detail = await store.getBook(created.bookId, { userId: null, deviceId: 'device-a' });
  assert.equal(detail?.scannedThrough, 0);
  assert.equal(detail?.status, 'reading');
});

test('章节返回顺序颠倒时仍按章节顺序推进', async () => {
  const store = createChronicleStore(memoryQuery({ reverseChapters: true }));
  const created = await store.createBook({
    title: '短书',
    text: `第1章 长章\n${'字'.repeat(6001)}\n\n第2章 尾\n完。`,
    userId: null,
    deviceId: 'device-a',
  });

  await store.advanceRunningJobs();
  await store.advanceRunningJobs();
  const detail = await store.getBook(created.bookId, { userId: null, deviceId: 'device-a' });
  assert.equal(detail?.scannedThrough, 0);
  assert.equal(detail?.status, 'reading');
});
