import { strFromU8, unzipSync } from 'fflate';

export class EpubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EpubError';
  }
}

interface ManifestItem {
  href: string;
  mediaType: string;
  nav: boolean;
}

export function epubToText(data: Uint8Array): { title: string | null; text: string } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new EpubError('不是有效的 EPUB 文件');
  }
  const archive = new Map<string, Uint8Array>();
  for (const [name, bytes] of Object.entries(files)) {
    archive.set(name.replace(/\\/g, '/').replace(/^\/+/, ''), bytes);
  }

  const container = readArchive(archive, 'META-INF/container.xml');
  if (!container) throw new EpubError('EPUB 缺少目录');
  const rootPath = attr(firstTag(strFromU8(container), 'rootfile'), 'full-path');
  if (!rootPath) throw new EpubError('EPUB 缺少目录');

  const opfPath = resolvePath('', rootPath);
  const opfBytes = readArchive(archive, opfPath);
  if (!opfBytes) throw new EpubError('EPUB 缺少目录');
  const opf = strFromU8(opfBytes);
  const title = elementText(opf, 'title');

  const manifest = new Map<string, ManifestItem>();
  for (const tag of tags(opf, 'item')) {
    const id = attr(tag, 'id');
    const href = attr(tag, 'href');
    if (!id || !href) continue;
    const properties = (attr(tag, 'properties') || '').split(/\s+/);
    manifest.set(id, {
      href: decodeHref(href),
      mediaType: attr(tag, 'media-type') || '',
      nav: properties.includes('nav'),
    });
  }

  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : '';
  const pieces: string[] = [];
  for (const tag of tags(opf, 'itemref')) {
    if ((attr(tag, 'linear') || '').toLowerCase() === 'no') continue;
    const idref = attr(tag, 'idref');
    const item = idref ? manifest.get(idref) : undefined;
    if (!item || item.nav || !isChapterDocument(item)) continue;
    const file = readArchive(archive, resolvePath(base, item.href));
    if (!file) continue;
    const text = htmlToText(strFromU8(file));
    if (text) pieces.push(text);
  }

  const text = pieces.join('\n\n').trim();
  if (!text) throw new EpubError('EPUB 里没有可读正文');
  return { title, text };
}

function readArchive(archive: Map<string, Uint8Array>, path: string): Uint8Array | undefined {
  const exact = archive.get(path);
  if (exact) return exact;
  const lower = path.toLowerCase();
  for (const [name, bytes] of archive) {
    if (name.toLowerCase() === lower) return bytes;
  }
  return undefined;
}

function isChapterDocument(item: ManifestItem): boolean {
  const type = item.mediaType.toLowerCase();
  if (type.includes('ncx') || type.includes('css') || type.includes('image')) return false;
  if (type.includes('html') || type === 'text/plain') return true;
  return /\.x?html?$/i.test(item.href);
}

function resolvePath(base: string, href: string): string {
  const clean = href.split('#')[0].split('?')[0];
  const parts: string[] = [];
  for (const part of `${base}${clean}`.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function decodeHref(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}

function tags(xml: string, localName: string): string[] {
  const re = new RegExp(`<(?:[\\w.-]+:)?${localName}\\b([^>]*)\\/?>`, 'gi');
  return [...xml.matchAll(re)].map(match => match[1] || '');
}

function firstTag(xml: string, localName: string): string {
  return tags(xml, localName)[0] || '';
}

function attr(source: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = source.match(re);
  if (!match) return null;
  return match[1] ?? match[2] ?? '';
}

function elementText(xml: string, localName: string): string | null {
  const re = new RegExp(`<(?:[\\w.-]+:)?${localName}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${localName}>`, 'i');
  const match = xml.match(re);
  if (!match) return null;
  const text = decodeEntities(match[1].replace(/<[^>]+>/g, '')).trim();
  return text || null;
}

export function htmlToText(html: string): string {
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const body = bodyMatch ? bodyMatch[1] : html;
  const withoutNoise = body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  const withBreaks = withoutNoise
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, '\n')
    .replace(/<(p|div|h[1-6]|li|tr|blockquote|section|article)\b[^>]*>/gi, '\n');
  return decodeEntities(withBreaks.replace(/<[^>]+>/g, ''))
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => codePoint(Number(dec)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function codePoint(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  return String.fromCodePoint(code);
}
