const API_BASE = process.env.NEXT_PUBLIC_API_BASE || '';

export interface ChronicleIdentity {
  deviceId: string;
  userId: string | null;
}

export interface ChronicleBookSummary {
  id: string;
  title: string;
  status: string;
  chapterCount: number;
  scannedThrough: number;
}

export interface ChronicleChapter {
  id: string;
  chapterIndex: number;
  partIndex: number;
  partCount: number;
  title: string;
  content: string;
  scanStatus: string;
}

export interface ChronicleBookDetail extends ChronicleBookSummary {
  chapters: ChronicleChapter[];
}

export function chronicleIdentity(): ChronicleIdentity {
  const key = 'chronicle_device_id';
  const existing = globalThis.localStorage.getItem(key);
  const deviceId = existing || crypto.randomUUID();
  if (!existing) globalThis.localStorage.setItem(key, deviceId);
  return { deviceId, userId: null };
}

export function chronicleHeaders(identity: ChronicleIdentity): Record<string, string> {
  const headers: Record<string, string> = { 'x-device-id': identity.deviceId };
  if (identity.userId) headers['x-user-id'] = identity.userId;
  return headers;
}

async function chronicleFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const identityHeaders = chronicleHeaders(chronicleIdentity());
  for (const [key, value] of Object.entries(identityHeaders)) {
    headers.set(key, value);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `请求失败 ${res.status}`;
    try {
      const body = await res.json() as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // 响应体不是 JSON 时保留状态码说明
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export function listChronicleBooks(): Promise<ChronicleBookSummary[]> {
  return chronicleFetch<ChronicleBookSummary[]>('/api/chronicle/books');
}

export function createChronicleBook(input: { title: string; text: string }): Promise<{ bookId: string; chapterCount: number }> {
  return chronicleFetch<{ bookId: string; chapterCount: number }>('/api/chronicle/books', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: input.title, text: input.text }),
  });
}

export function createChronicleEpub(input: { title: string; filename: string; file: Blob }): Promise<{ bookId: string; chapterCount: number }> {
  const params = new URLSearchParams();
  if (input.title.trim()) params.set('title', input.title.trim());
  if (input.filename.trim()) params.set('filename', input.filename.trim());
  const query = params.toString();
  return chronicleFetch<{ bookId: string; chapterCount: number }>(`/api/chronicle/books${query ? `?${query}` : ''}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/epub+zip' },
    body: input.file,
  });
}

export interface ChroniclePersonButton {
  id: string;
  name: string;
  branch: string;
  roleLine: string;
  coverage: string;
}

export interface ChroniclePersonEvent {
  id: string;
  chapterIndex: number;
  chapterTitle: string;
  summary: string;
  quote: string;
  timeLabel: string;
  place: string;
  narrative: string;
}

export interface ChroniclePersonKin {
  personId: string;
  name: string;
  label: string;
}

export interface ChroniclePerson {
  id: string;
  name: string;
  branch: string;
  generation: string;
  roleLine: string;
  coverage: string;
  events: ChroniclePersonEvent[];
  kin: ChroniclePersonKin[];
}

export function getChronicleBook(id: string): Promise<ChronicleBookDetail> {
  return chronicleFetch<ChronicleBookDetail>(`/api/chronicle/books/${encodeURIComponent(id)}`);
}

export function listChroniclePeople(bookId: string): Promise<ChroniclePersonButton[]> {
  return chronicleFetch<ChroniclePersonButton[]>(`/api/chronicle/books/${encodeURIComponent(bookId)}/people`);
}

export function locateChronicleName(bookId: string, name: string): Promise<{ personId: string | null; count: number }> {
  return chronicleFetch(`/api/chronicle/books/${encodeURIComponent(bookId)}/locate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
}

export function getChroniclePerson(bookId: string, personId: string): Promise<ChroniclePerson> {
  return chronicleFetch(`/api/chronicle/books/${encodeURIComponent(bookId)}/people/${encodeURIComponent(personId)}`);
}

export function retryChronicleBook(bookId: string): Promise<{ ok: boolean }> {
  return chronicleFetch(`/api/chronicle/books/${encodeURIComponent(bookId)}/retry`, { method: 'POST' });
}
