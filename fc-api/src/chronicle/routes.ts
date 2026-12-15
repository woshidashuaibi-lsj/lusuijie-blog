import { Router, type Request, type Response } from 'express';
import type { ChronicleStore, Identity } from './store';

const MAX_TEXT_BYTES = 5 * 1024 * 1024;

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

  router.post('/api/chronicle/books', async (req, res) => {
    const identity = readIdentity(req);
    if (!identity) {
      rejectMissingIdentity(res);
      return;
    }
    const text = (req.body as { text?: unknown } | undefined)?.text;
    if (typeof text !== 'string' || text.trim().length === 0) {
      res.status(400).json({ message: '正文不能为空' });
      return;
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_TEXT_BYTES) {
      res.status(413).json({ message: '正文超过 5MB' });
      return;
    }
    const rawTitle = (req.body as { title?: unknown }).title;
    const title = typeof rawTitle === 'string' && rawTitle.trim().length > 0 ? rawTitle.trim() : '未命名小说';
    try {
      const created = await store.createBook({
        title,
        text,
        userId: identity.userId,
        deviceId: identity.deviceId,
      });
      res.json(created);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: '创建失败' });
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
  const timer = setInterval(() => {
    store.advanceRunningJobs().catch(error => {
      console.error(error);
    });
  }, 5000);
  timer.unref();
}
