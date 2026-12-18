import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { epubToText } from './epub';

function chapter(title: string, body: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><title>${title}</title></head>
  <body><h1>${title}</h1><p>${body}</p></body>
</html>`;
}

function sampleEpub(): Uint8Array {
  const container = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;
  const opf = `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>诡秘之主</dc:title>
  </metadata>
  <manifest>
    <item media-type="application/xhtml+xml" href="nav.xhtml" id="nav" properties="nav"/>
    <item href="chap1.xhtml" id="c1" media-type="application/xhtml+xml"/>
    <item id="c2" media-type="application/xhtml+xml" href="chap2.xhtml"/>
    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="nav" linear="no"/>
    <itemref idref="cover"/>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
  </spine>
</package>`;
  return zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(container),
    'OEBPS/content.opf': strToU8(opf),
    'OEBPS/nav.xhtml': strToU8(chapter('目录', '第一章 绯红')),
    'OEBPS/cover.xhtml': strToU8(chapter('封面', '爱潜水的乌贼')),
    'OEBPS/chap1.xhtml': strToU8(chapter('第一章 绯红', '克莱恩醒来，看见&amp;记住了。')),
    'OEBPS/chap2.xhtml': strToU8(chapter('第二章 情况', '他看了看四周。')),
  });
}

test('按 spine 抽出章节，并跳过目录', () => {
  const extracted = epubToText(sampleEpub());
  assert.equal(extracted.title, '诡秘之主');
  assert.match(extracted.text, /^封面\n爱潜水的乌贼/);
  assert.match(extracted.text, /第一章 绯红\n克莱恩醒来，看见&记住了。/);
  assert.match(extracted.text, /第二章 情况\n他看了看四周。/);
  assert.doesNotMatch(extracted.text, /目录/);
});

test('损坏的压缩包会说明不是 EPUB', () => {
  assert.throws(() => epubToText(strToU8('not-a-zip')), /不是有效的 EPUB 文件/);
});
