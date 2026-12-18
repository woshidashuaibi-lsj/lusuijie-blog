import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverageLine } from './biography';
import { parseMerge } from './merge';
import { parseBiography } from './biography';
import { parseChapterCard } from './scan';

const content = '李渊看着儿子李明。李渊是李明的父亲。';

test('章节卡片只接受正文里的原文和人名', () => {
  const card = parseChapterCard(JSON.stringify({
    people: [
      { name: '李渊', aliases: ['族长'], branch: '长房', generation: '', roleLine: '族长' },
      { name: '李明', aliases: [], branch: '长房', generation: '', roleLine: '儿子' },
    ],
    events: [{ summary: '李渊看着儿子。', quote: '李渊看着儿子李明。', timeLabel: '', place: '', people: ['李渊', '李明'], thread: '父子' }],
    kinship: [{ from: '李渊', to: '李明', relation: 'parent', quote: '李渊是李明的父亲。', certain: true }],
  }), content);
  assert.equal(card.people.length, 2);
  assert.deepEqual(card.people[0].aliases, []);
  assert.equal(card.events[0].quote, '李渊看着儿子李明。');
  assert.equal(card.kinship[0].relation, 'parent');
});

test('原文不在正文中时拒绝这张卡片', () => {
  assert.throws(() => parseChapterCard(JSON.stringify({
    people: [{ name: '李渊', aliases: [], roleLine: '' }],
    events: [{ summary: '编造', quote: '这句话不在正文里', people: ['李渊'] }],
    kinship: [],
  }), content), /事件原文不在正文中/);
});

test('和上一段相同的原文会被丢掉', () => {
  const card = parseChapterCard(JSON.stringify({
    people: [],
    events: [{ summary: '重复', quote: '李渊看着儿子李明。', people: [] }],
    kinship: [],
  }), content, ['李渊看着儿子李明。']);
  assert.equal(card.events.length, 0);
});

test('合并只能指向已有人物', () => {
  const decisions = parseMerge('{"merges":[{"name":"族长","intoId":"p1"},{"name":"李明","intoId":null}]}', new Set(['p1']));
  assert.deepEqual(decisions, [
    { name: '族长', intoId: 'p1' },
    { name: '李明', intoId: null },
  ]);
  assert.throws(() => parseMerge('{"merges":[{"name":"族长","intoId":"missing"}]}', new Set(['p1'])), /不存在的人物/);
});

test('生平只保留事件里有的段落', () => {
  const sections = parseBiography('{"sections":[{"eventId":"e1","text":"他在祠堂看着儿子。"},{"eventId":"nope","text":"丢掉"}]}', new Set(['e1']));
  assert.deepEqual(sections, [{ eventId: 'e1', text: '他在祠堂看着儿子。' }]);
});

test('提前读过的章节单独写在进度里', () => {
  assert.equal(coverageLine({
    chapterCount: 10,
    scannedThrough: 2,
    aheadChapters: [8, 5],
    bioThrough: -1,
    lastSeen: 8,
  }), '全书读到第 3 章，已提前读过第 6、9 章');
  assert.equal(coverageLine({
    chapterCount: 3,
    scannedThrough: 2,
    aheadChapters: [],
    bioThrough: 2,
    lastSeen: 1,
  }), '已覆盖全书');
});
