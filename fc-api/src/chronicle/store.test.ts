import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryQuery } from './memoryQuery';
import { type ChronicleScanner } from './scanner';
import { createChronicleStore } from './store';

const emptyScanner: ChronicleScanner = {
  async scan() {
    return { people: [], events: [], kinship: [] };
  },
  async merge() {
    return [];
  },
  async writeBio() {
    return [];
  },
};

test('创建的书只对同一设备可见，并按段推进', async () => {
  const store = createChronicleStore(memoryQuery(), emptyScanner);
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
  const store = createChronicleStore(memoryQuery({ reverseChapters: true }), emptyScanner);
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

test('读完一段后出现人物按钮，失败三次则停住', async () => {
  let calls = 0;
  const scanner: ChronicleScanner = {
    async scan() {
      calls += 1;
      if (calls < 4) throw new Error('暂时失败');
      return {
        people: [
          { name: '李渊', aliases: [], branch: '长房', generation: '', roleLine: '父亲' },
          { name: '李明', aliases: [], branch: '长房', generation: '', roleLine: '儿子' },
        ],
        events: [{
          summary: '李渊看着儿子。',
          quote: '李渊看着儿子李明。',
          timeLabel: '',
          place: '',
          people: ['李渊', '李明'],
          thread: '父子',
        }],
        kinship: [{ from: '李渊', to: '李明', relation: 'parent', quote: '李渊是李明的父亲。', certain: true }],
      };
    },
    async merge() {
      return [];
    },
    async writeBio() {
      return [];
    },
  };
  const store = createChronicleStore(memoryQuery(), scanner);
  const created = await store.createBook({
    title: '短书',
    text: '第1章 祠堂\n李渊看着儿子李明。李渊是李明的父亲。',
    userId: null,
    deviceId: 'device-a',
  });
  const identity = { userId: null, deviceId: 'device-a' };
  await store.advanceRunningJobs();
  await store.advanceRunningJobs();
  await store.advanceRunningJobs();
  const failed = await store.getBook(created.bookId, identity);
  assert.equal(failed?.status, 'failed');

  await store.retryBook(created.bookId, identity);
  await store.advanceRunningJobs();
  const people = await store.listPeople(created.bookId, identity);
  assert.deepEqual(people?.map(person => person.name).sort(), ['李明', '李渊']);
  const father = people?.find(person => person.name === '李渊');
  const detail = father ? await store.getPerson(created.bookId, father.id, identity) : null;
  assert.equal(detail?.events[0]?.quote, '李渊看着儿子李明。');
  assert.equal(detail?.kin[0]?.label, '子女');
});
