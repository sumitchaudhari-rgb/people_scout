'use client';

import { useEffect, useState } from 'react';
import { Alert } from '@/components/ui/card';
import { getStatusApi, type AppStatus } from '@/lib/client/api';

export type { AppStatus };

export function useAppStatus() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getStatusApi(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setStatus(data);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
    };
  }, []);
  return status;
}

/** Tells a first-time user which key is missing, before they hit an error. */
export function SetupNotice() {
  const status = useAppStatus();
  if (!status || status.search.configured) return null;
  return (
    <Alert tone="info" className="text-left">
      <strong>Almost ready.</strong> Add <code>BRIGHTDATA_API_KEY</code> to <code>.env.local</code> and restart{' '}
      <code>npm run dev</code>. Get a key in your{' '}
      <a className="underline" href="https://brightdata.com/cp/setting/users" target="_blank" rel="noopener noreferrer">
        Bright Data account settings
      </a>
      .
    </Alert>
  );
}
