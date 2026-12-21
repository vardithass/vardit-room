import type { Config, Context } from '@netlify/functions';
import { blobsKV } from '../lib/kv';
import { handleAuth } from '../lib/authHandler';
import { assertSecret } from '../lib/session';

export default async (req: Request, context: Context) => {
  const { RP_ID, APP_ORIGIN } = process.env;
  if (!RP_ID || !APP_ORIGIN) return new Response(JSON.stringify({ error: 'server_not_configured' }), { status: 500 });
  return handleAuth(req, context.params.action ?? '', {
    kv: await blobsKV(),
    env: { SESSION_SECRET: assertSecret(process.env.SESSION_SECRET), SETUP_CODE: process.env.SETUP_CODE, RP_ID, APP_ORIGIN },
    ip: context.ip,
  });
};

export const config: Config = {
  path: '/api/auth/:action',
  method: ['POST'],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
