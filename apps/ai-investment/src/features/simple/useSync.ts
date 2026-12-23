import { useCallback, useEffect, useState } from 'react';
import { autoSync, type SyncState } from '../../services/marketData';
import { signIn } from '../../services/session';

export interface Sync { state: SyncState; at: string | null; connect: () => void; retry: () => void }

/** Refreshes on open, on return to the app, and every ten minutes while it is on screen. */
export function useSync(at: string | null, ready: boolean): Sync {
  const [state, setState] = useState<SyncState>('idle');
  const run = useCallback(async (force = false) => {
    if (force) setState('busy');
    setState(await autoSync(force));
  }, []);
  useEffect(() => {
    if (!ready) return;
    const go = () => { if (document.visibilityState === 'visible') void run(); };
    go();
    document.addEventListener('visibilitychange', go);
    const t = setInterval(go, 10 * 60_000 + 5_000);
    return () => { document.removeEventListener('visibilitychange', go); clearInterval(t); };
  }, [ready, run]);
  const connect = useCallback(() => { void signIn().then(() => run(true), (e: Error) => setState(e.name === 'NotAllowedError' ? 'signin' : 'failed')); }, [run]);
  return { state, at, connect, retry: () => void run(true) };
}
