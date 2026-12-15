import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryQuery } from './memoryQuery';
import { createChronicleStore } from './store';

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
