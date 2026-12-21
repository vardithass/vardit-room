import type { Config } from '@netlify/functions';
import { blobsKV } from '../lib/kv';
import { currentUsage } from '../lib/budget';
import { assertSecret, bearer, verifySession } from '../lib/session';

/** Usage and budget tier for the settings screen. Requires a session. */
export default async (req: Request) => {
  if (!verifySession(bearer(req), assertSecret(process.env.SESSION_SECRET))) return new Response(JSON.stringify({ error: 'auth' }), { status: 401 });
  return new Response(JSON.stringify(await currentUsage(await blobsKV())), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
};

export const config: Config = { path: '/api/usage', method: ['GET'], rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
