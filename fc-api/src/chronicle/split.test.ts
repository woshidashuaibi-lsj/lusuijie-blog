import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitBookText } from './split';

test('按章节标题切开三章', () => {
  const text = '第1章 开篇\n甲登场。\n\n第2章 祠堂\n乙认父。\n\n第3章 夜话\n甲再次出现。';
  const parts = splitBookText(text);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map(p => p.title), ['第1章 开篇', '第2章 祠堂', '第3章 夜话']);
  assert.equal(parts[0].content, '甲登场。');
  assert.equal(parts[1].chapterIndex, 1);
  assert.equal(parts[2].partCount, 1);
});

test('没有章节标题时按空行分段', () => {
  const parts = splitBookText('第一段。\n\n第二段。');
  assert.deepEqual(parts.map(p => p.title), ['第 1 章', '第 2 章']);
  assert.equal(parts[1].content, '第二段。');
});

test('超过 6000 个码点时重叠 200', () => {
  const content = '字'.repeat(6001);
  const parts = splitBookText(`第一章 长章\n${content}`);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].partCount, 2);
  assert.equal([...parts[0].content].length, 6000);
  assert.equal([...parts[1].content].length, 201);
  assert.equal(parts[1].content.startsWith('字'.repeat(200)), true);
});

test('空文本返回空数组', () => {
  assert.deepEqual(splitBookText('  \n\t '), []);
});
