import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markNextPart, type ChapterScan } from './progress';

function pending(): ChapterScan[] {
  return [
    { chapterIndex: 0, partIndex: 0, partCount: 2, done: false },
    { chapterIndex: 0, partIndex: 1, partCount: 2, done: false },
    { chapterIndex: 1, partIndex: 0, partCount: 1, done: false },
  ];
}

test('只完成第一章第一段时连续进度仍是 -1', () => {
  const step = markNextPart(pending());
  assert.equal(step.scannedThrough, -1);
  assert.equal(step.complete, false);
  assert.equal(step.parts[0].done, true);
  assert.equal(step.parts[1].done, false);
});

test('第一章两段都完成后进度到 0', () => {
  const once = markNextPart(pending());
  const twice = markNextPart(once.parts);
  assert.equal(twice.scannedThrough, 0);
  assert.equal(twice.complete, false);
});

test('全部完成后进度到最后一章', () => {
  let parts = pending();
  let scannedThrough = -1;
  let complete = false;
  while (!complete) {
    const step = markNextPart(parts);
    parts = step.parts;
    scannedThrough = step.scannedThrough;
    complete = step.complete;
  }
  assert.equal(scannedThrough, 1);
});

test('后面的章已完成时，前面的章未完成则进度仍是 -1', () => {
  const parts: ChapterScan[] = [
    { chapterIndex: 0, partIndex: 0, partCount: 2, done: false },
    { chapterIndex: 0, partIndex: 1, partCount: 2, done: false },
    { chapterIndex: 1, partIndex: 0, partCount: 1, done: true },
  ];
  const step = markNextPart(parts);
  assert.equal(step.scannedThrough, -1);
  assert.equal(step.complete, false);
  assert.equal(step.parts[0].done, true);
  assert.equal(step.parts[1].done, false);
  assert.equal(step.parts[2].done, true);
});
