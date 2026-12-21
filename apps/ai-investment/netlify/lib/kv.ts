/** Minimal key-value interface so security logic is testable without Netlify. */
export interface KV {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export class MemoryKV implements KV {
  private m = new Map<string, string>();
  async get<T>(key: string) { const v = this.m.get(key); return v === undefined ? null : (JSON.parse(v) as T); }
  async set<T>(key: string, value: T) { this.m.set(key, JSON.stringify(value)); }
  async delete(key: string) { this.m.delete(key); }
}

export async function blobsKV(storeName = 'app-state'): Promise<KV> {
  const { getStore } = await import('@netlify/blobs');
  const store = getStore({ name: storeName, consistency: 'strong' });
  return {
    get: async <T,>(key: string) => ((await store.get(key, { type: 'json' })) as T | null) ?? null,
    set: async <T,>(key: string, value: T) => { await store.setJSON(key, value); },
    delete: async (key: string) => { await store.delete(key); },
  };
}
