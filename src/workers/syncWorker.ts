/// <reference lib="webworker" />

// SAMAY Background Connectivity & Offline Queue Sync Worker
let timer: ReturnType<typeof setInterval> | null = null;
let lastKnownOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

async function probeConnectivity(forceFlush = false): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (lastKnownOnline) {
      lastKnownOnline = false;
      self.postMessage({ type: 'CONNECTIVITY', online: false });
    }
    return;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const isReachable = res.ok;
    const transitionedOnline = !lastKnownOnline && isReachable;
    lastKnownOnline = isReachable;

    self.postMessage({ type: 'CONNECTIVITY', online: isReachable });
    if (isReachable && (transitionedOnline || forceFlush)) {
      self.postMessage({ type: 'FLUSH_QUEUE' });
    }
  } catch {
    if (lastKnownOnline) {
      lastKnownOnline = false;
      self.postMessage({ type: 'CONNECTIVITY', online: false });
    }
  }
}

self.onmessage = (event: MessageEvent<{ type?: string }>) => {
  const msg = event.data;
  if (!msg?.type) return;

  if (msg.type === 'START') {
    if (timer) clearInterval(timer);
    void probeConnectivity(true);
    timer = setInterval(() => {
      void probeConnectivity(true);
    }, 8000);
  } else if (msg.type === 'STOP') {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  } else if (msg.type === 'CHECK_NOW') {
    void probeConnectivity(true);
  }
};
