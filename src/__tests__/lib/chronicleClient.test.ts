class MemoryStorage implements Storage {
  private store = new Map<string, string>();

  get length(): number {
    return this.store.size;
  }

  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }

  getItem(k: string): string | null {
    return this.store.get(k) ?? null;
  }

  setItem(k: string, v: string): void {
    this.store.set(k, v);
  }

  removeItem(k: string): void {
    this.store.delete(k);
  }

  clear(): void {
    this.store.clear();
  }
}

globalThis.localStorage = new MemoryStorage();

import { chronicleIdentity, chronicleHeaders } from '@/lib/chronicleClient';

describe('chronicleIdentity', () => {
  beforeEach(() => localStorage.clear());

  it('第一次生成 device id 并在之后复用', () => {
    const first = chronicleIdentity();
    const second = chronicleIdentity();
    expect(first.deviceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.deviceId).toBe(first.deviceId);
    expect(chronicleHeaders(first)['x-device-id']).toBe(first.deviceId);
  });
});
