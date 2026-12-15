import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import type { Server } from 'node:http';
import { memoryQuery } from './memoryQuery';
import { createChronicleRouter } from './routes';
import { createChronicleStore } from './store';

const MAX_TEXT_BYTES = 5 * 1024 * 1024;

async function closeServer(server: Server) {
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close(err => (err ? reject(err) : resolve()));
  });
}

test('空正文返回 400，超限思路由字节数决定', async () => {
  const app = express();
  app.use(express.json({ limit: '6mb' }));
  app.use(createChronicleRouter(createChronicleStore(memoryQuery())));
  const server = app.listen(0);
  const port = (server.address() as { port: number }).port;
  try {
    const empty = await fetch(`http://127.0.0.1:${port}/api/chronicle/books`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': 'device-a' },
      body: JSON.stringify({ title: '空', text: '   ' }),
    });
    assert.equal(empty.status, 400);

    const created = await fetch(`http://127.0.0.1:${port}/api/chronicle/books`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': 'device-a' },
      body: JSON.stringify({ title: '短书', text: '第1章 甲\n一句。' }),
    });
    assert.equal(created.status, 200);
    const body = await created.json() as { bookId: string; chapterCount: number };
    assert.equal(body.chapterCount, 1);

    const missingIdentity = await fetch(`http://127.0.0.1:${port}/api/chronicle/books`);
    assert.equal(missingIdentity.status, 400);

    const oversized = await fetch(`http://127.0.0.1:${port}/api/chronicle/books`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': 'device-a' },
      body: JSON.stringify({ title: '超限', text: Buffer.alloc(MAX_TEXT_BYTES + 1, 0x61).toString() }),
    });
    assert.equal(oversized.status, 413);

    const missingBook = await fetch(`http://127.0.0.1:${port}/api/chronicle/books/missing`, {
      headers: { 'x-device-id': 'device-a' },
    });
    assert.equal(missingBook.status, 404);

    const detail = await fetch(`http://127.0.0.1:${port}/api/chronicle/books/${body.bookId}`, {
      headers: { 'x-device-id': 'device-a' },
    });
    assert.equal(detail.status, 200);
    const book = await detail.json() as { id: string; title: string; chapterCount: number };
    assert.equal(book.id, body.bookId);
    assert.equal(book.title, '短书');
    assert.equal(book.chapterCount, 1);

    const unnamed = await fetch(`http://127.0.0.1:${port}/api/chronicle/books`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-device-id': 'device-a' },
      body: JSON.stringify({ text: '第1章 乙\n一句。' }),
    });
    assert.equal(unnamed.status, 200);
    const unnamedBody = await unnamed.json() as { bookId: string };
    const unnamedDetail = await fetch(`http://127.0.0.1:${port}/api/chronicle/books/${unnamedBody.bookId}`, {
      headers: { 'x-device-id': 'device-a' },
    });
    const unnamedBook = await unnamedDetail.json() as { title: string };
    assert.equal(unnamedBook.title, '未命名小说');
  } finally {
    await closeServer(server);
  }
});
