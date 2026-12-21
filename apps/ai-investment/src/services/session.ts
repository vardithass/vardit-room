import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { getDB } from '../data/db';

/** Session token: kept in IndexedDB only until it expires (12 h). Never a static secret in the bundle. */
const KEY = 'session';
interface Stored { token: string; exp: number }

export async function getToken(): Promise<string | null> {
  const row = await getDB().settings.get(KEY);
  const s = row?.value as Stored | undefined;
  if (!s || s.exp * 1000 <= Date.now()) return null;
  return s.token;
}

async function store(token: string) {
  const payload = JSON.parse(atob(token.split('.')[0]!.replace(/-/g, '+').replace(/_/g, '/'))) as { exp: number };
  await getDB().settings.put({ key: KEY, value: { token, exp: payload.exp } satisfies Stored });
}
export const signOut = () => getDB().settings.delete(KEY);

async function post<T>(path: string, body: unknown = {}): Promise<T> {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(j.error ?? `http_${r.status}`);
  return j;
}

export const authStatus = () => post<{ registered: number; maxDevices: number; registrationOpen: boolean }>('/api/auth/status');

export async function registerDevice(setupCode: string) {
  const { options, handle } = await post<{ options: Parameters<typeof startRegistration>[0]['optionsJSON']; handle: string }>('/api/auth/register-options', { setupCode });
  const response = await startRegistration({ optionsJSON: options });
  const { token } = await post<{ token: string }>('/api/auth/register-verify', { handle, response });
  await store(token);
}

export async function signIn() {
  const { options, handle } = await post<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON']; handle: string }>('/api/auth/login-options');
  const response = await startAuthentication({ optionsJSON: options });
  const { token } = await post<{ token: string }>('/api/auth/login-verify', { handle, response });
  await store(token);
}
