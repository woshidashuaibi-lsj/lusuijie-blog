import express, { Router, type Request, type Response } from 'express';
import { EpubError, epubToText } from './epub';
import type { ChronicleStore, Identity } from './store';

const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_EPUB_TEXT_BYTES = 20 * 1024 * 1024;

function headerOrNull(req: Request, name: string): string | null {
  const value = req.get(name);
  if (!value || value.trim().length === 0) return null;
  return value.trim();
}

function readIdentity(req: Request): Identity | null {
  const userId = headerOrNull(req, 'x-user-id');
  const deviceId = headerOrNull(req, 'x-device-id');
  if (!userId && !deviceId) return null;
  return { userId, deviceId };
}

function rejectMissingIdentity(res: Response): void {
  res.status(400).json({ message: '缺少身份' });
}

function isTooLarge(error: unknown): boolean {
  return Boolean(error) && typeof error === 'object' && (error as { type?: string }).type === 'entity.too.large';
}

function queryText(req: Request, name: string): string | null {
  const value = req.query[name];
  if (typeof value !== 'string' || value.trim().length === 0) return null;
  return value.trim();
}

async function readUpload(req: Request, res: Response): Promise<{ title: string; text: string } | null> {
  if (Buffer.isBuffer(req.body)) {
    let extracted: { title: string | null; text: string };
    try {
      extracted = epubToText(req.body);
    } catch (error) {
      const message = error instanceof EpubError ? error.message : '不是有效的 EPUB 文件';
      res.status(400).json({ message });
      return null;
    }
    if (Buffer.byteLength(extracted.text, 'utf8') > MAX_EPUB_TEXT_BYTES) {
      res.status(413).json({ message: '正文超过 20MB' });
      return null;
    }
    const filename = queryText(req, 'filename')?.replace(/\.epub$/i, '').trim() || null;
    return {
      title: queryText(req, 'title') || extracted.title || filename || '未命名小说',
      text: extracted.text,
    };
  }

  const text = (req.body as { text?: unknown } | undefined)?.text;
  if (typeof text !== 'string' || text.trim().length === 0) {
    res.status(400).json({ message: '正文不能为空' });
    return null;
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
    res.status(413).json({ message: '正文超过 5MB' });
    return null;
  }
  const rawTitle = (req.body as { title?: unknown }).title;
  const title = typeof rawTitle === 'string' && rawTitle.trim().length > 0 ? rawTitle.trim() : '未命名小说';
  return { title, text };
}

export function createChronicleRouter(store: ChronicleStore): Router {
  const router = Router();

  router.get('/api/chronicle/books', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    try {
      res.json(await store.listBooks(identity));
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '读取书单失败' });
    }
  });

  router.post(
    '/api/chronicle/books',
    (req, res, next) => {
      express.raw({ type: 'application/epub+zip', limit: '40mb' })(req, res, (error?: unknown) => {
        if (isTooLarge(error)) {
          res.status(413).json({ message: 'EPUB 超过 40MB' });
          return;
        }
        next(error);
      });
    },
    async (req, res) => {
      const identity = readIdentity(req);
      if (!identity) {
        rejectMissingIdentity(res);
        return;
      }
      const parsed = await readUpload(req, res);
      if (!parsed) return;
      try {
        const created = await store.createBook({
          title: parsed.title,
          text: parsed.text,
          userId: identity.userId,
          deviceId: identity.deviceId,
        });
        res.json(created);
      } catch (error) {
        console.error(error);
        res.status(500).json({ message: '创建失败' });
      }
    },
  );

  router.get('/api/chronicle/books/:id/people', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    try {
      const people = await store.listPeople(req.params.id, identity);
      if (!people) {
        res.status(404).json({ message: '找不到这本书' });
        return;
      }
      res.json(people);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '读取人物失败' });
    }
  });

  router.get('/api/chronicle/books/:id/people/:personId', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    try {
      const person = await store.getPerson(req.params.id, req.params.personId, identity);
      if (!person) {
        res.status(404).json({ message: '找不到这个人' });
        return;
      }
      res.json(person);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '读取生平失败' });
    }
  });

  router.post('/api/chronicle/books/:id/locate', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    const name = (req.body as { name?: unknown } | undefined)?.name;
    if (typeof name !== 'string' || name.trim().length === 0) {
      res.status(400).json({ message: '缺少人名' });
      return;
    }
    try {
      const located = await store.locateName(req.params.id, name, identity);
      if (!located) {
        res.status(404).json({ message: '找不到这本书' });
        return;
      }
      res.json(located);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '定位失败' });
    }
  });

  router.post('/api/chronicle/books/:id/retry', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    try {
      const ok = await store.retryBook(req.params.id, identity);
      if (!ok) {
        res.status(404).json({ message: '找不到这本书' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '重试失败' });
    }
  });

  router.get('/api/chronicle/books/:id', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    try {
      const book = await store.getBook(req.params.id, identity);
      if (!book) {
        res.status(404).json({ message: '找不到这本书' });
        return;
      }
      res.json(book);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '读取书籍失败' });
    }
  });

  return router;
}

export function startChronicleWorker(store: ChronicleStore): void {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    store.advanceRunningJobs().catch(error => {
      console.error(error);
    }).finally(() => {
      busy = false;
    });
  }, 5000);
  timer.unref();
}
