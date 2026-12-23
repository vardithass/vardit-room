import type { Config } from '@netlify/functions';
import { blobsKV } from '../lib/kv';
import { handlePrices } from '../lib/pricesHandler';
import { assertSecret } from '../lib/session';

export default async (req: Request) =>
  handlePrices(req, {
    kv: await blobsKV(),
    env: {
      SESSION_SECRET: assertSecret(process.env.SESSION_SECRET),
      FINNHUB_API_KEY: process.env.FINNHUB_API_KEY,
      TWELVEDATA_API_KEY: process.env.TWELVEDATA_API_KEY,
      APP_ORIGIN: process.env.APP_ORIGIN,
    },
    fetch,
  });

export const config: Config = {
  path: '/api/prices',
  method: ['POST'],
  // Layer 1 of 3: Netlify rate limiting per IP (window max 180 s).
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
