import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import type { Server } from 'node:http';
import { strToU8, zipSync } from 'fflate';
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

    const epub = await fetch(`http://127.0.0.1:${port}/api/chronicle/books?title=${encodeURIComponent('自定书名')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/epub+zip', 'x-device-id': 'device-a' },
      body: Buffer.from(sampleEpub()),
    });
    assert.equal(epub.status, 200);
    const epubBody = await epub.json() as { bookId: string; chapterCount: number };
    assert.equal(epubBody.chapterCount, 2);
    const epubDetail = await fetch(`http://127.0.0.1:${port}/api/chronicle/books/${epubBody.bookId}`, {
      headers: { 'x-device-id': 'device-a' },
    });
    const epubBook = await epubDetail.json() as { title: string; chapters: { title: string; content: string }[] };
    assert.equal(epubBook.title, '自定书名');
    assert.deepEqual(epubBook.chapters.map(chapter => chapter.title), ['第一章 绯红', '第二章 情况']);
    assert.match(epubBook.chapters[0].content, /看见&记住了/);

    const titledByBook = await fetch(`http://127.0.0.1:${port}/api/chronicle/books?filename=${encodeURIComponent('备用.epub')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/epub+zip', 'x-device-id': 'device-a' },
      body: Buffer.from(sampleEpub()),
    });
    assert.equal(titledByBook.status, 200);
    const titledBody = await titledByBook.json() as { bookId: string };
    const titledDetail = await fetch(`http://127.0.0.1:${port}/api/chronicle/books/${titledBody.bookId}`, {
      headers: { 'x-device-id': 'device-a' },
    });
    const titledBook = await titledDetail.json() as { title: string };
    assert.equal(titledBook.title, '诡秘之主');

    const broken = await fetch(`http://127.0.0.1:${port}/api/chronicle/books`, {
      method: 'POST',
      headers: { 'content-type': 'application/epub+zip', 'x-device-id': 'device-a' },
      body: Buffer.from('not-a-zip'),
    });
    assert.equal(broken.status, 400);
  } finally {
    await closeServer(server);
  }
});

function sampleEpub(): Uint8Array {
  const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`;
  const opf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>诡秘之主</dc:title></metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="chap1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="chap2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="nav" linear="no"/>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>`;
  const page = (title: string, body: string) =>
    `<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>${title}</h1><p>${body}</p></body></html>`;
  return zipSync({
    'META-INF/container.xml': strToU8(container),
    'OEBPS/content.opf': strToU8(opf),
    'OEBPS/nav.xhtml': strToU8(page('目录', '不要收进正文')),
    'OEBPS/chap1.xhtml': strToU8(page('第一章 绯红', '克莱恩醒来，看见&amp;记住了。')),
    'OEBPS/chap2.xhtml': strToU8(page('第二章 情况', '他看了看四周。')),
  });
}
