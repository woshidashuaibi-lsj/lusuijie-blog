class Storage {
  store = new Map<string, string>();
  getItem(k: string) { return this.store.get(k) ?? null }
  setItem(k: string, v: string) { this.store.set(k, v) }
  clear() { this.store.clear() }
}

globalThis.localStorage = new Storage() as unknown as Storage;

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
