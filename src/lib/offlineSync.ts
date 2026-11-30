import { useEffect, useState } from 'react';
import type { SamayState } from '../../shared/types';

export interface QueuedOfflineAction {
  id: string;
  label: string;
  url: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  body?: string;
  createdAt: string;
  retries: number;
  lastError?: string;
}

export interface OfflineSyncSnapshot {
  isOnline: boolean;
  isSyncing: boolean;
  pendingActions: QueuedOfflineAction[];
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  serviceWorkerReady: boolean;
}

const DB_NAME = 'samay-offline-db';
const DB_VERSION = 1;
const STORE_KV = 'kv';
const STORE_QUEUE = 'queue';
const LS_STATE_KEY = 'samay_offline_state_v1';
const LS_QUEUE_KEY = 'samay_offline_queue_v1';

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function cacheSamayState(state: SamayState): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_KV, 'readwrite');
        tx.objectStore(STORE_KV).put(state, 'latestState');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // fall through to localStorage
    }
  }
  try {
    localStorage.setItem(LS_STATE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export async function getCachedSamayState(): Promise<SamayState | null> {
  const db = await openOfflineDb();
  if (db) {
    try {
      const cached = await new Promise<SamayState | null>((resolve, reject) => {
        const tx = db.transaction(STORE_KV, 'readonly');
        const req = tx.objectStore(STORE_KV).get('latestState');
        req.onsuccess = () => resolve((req.result as SamayState) ?? null);
        req.onerror = () => reject(req.error);
      });
      if (cached) return cached;
    } catch {
      // fall through
    }
  }
  try {
    const raw = localStorage.getItem(LS_STATE_KEY);
    return raw ? (JSON.parse(raw) as SamayState) : null;
  } catch {
    return null;
  }
}

async function readQueueFromStorage(): Promise<QueuedOfflineAction[]> {
  const db = await openOfflineDb();
  if (db) {
    try {
      const items = await new Promise<QueuedOfflineAction[]>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readonly');
        const req = tx.objectStore(STORE_QUEUE).getAll();
        req.onsuccess = () => resolve((req.result as QueuedOfflineAction[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      // fallback
    }
  }
  try {
    const raw = localStorage.getItem(LS_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedOfflineAction[]) : [];
  } catch {
    return [];
  }
}

async function writeActionToStorage(action: QueuedOfflineAction): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).put(action);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // fallback
    }
  }
  const list = await readQueueFromStorage();
  const next = [...list.filter((i) => i.id !== action.id), action];
  try {
    localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

async function deleteActionFromStorage(id: string): Promise<void> {
  const db = await openOfflineDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, 'readwrite');
        tx.objectStore(STORE_QUEUE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return;
    } catch {
      // fallback
    }
  }
  const list = await readQueueFromStorage();
  try {
    localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(list.filter((i) => i.id !== id)));
  } catch {
    // ignore
  }
}

// Reactive Sync Manager Singleton
let snapshot: OfflineSyncSnapshot = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  isSyncing: false,
  pendingActions: [],
  lastSyncedAt: null,
  lastSyncError: null,
  serviceWorkerReady: false,
};

const listeners = new Set<(s: OfflineSyncSnapshot) => void>();
let workerInstance: Worker | null = null;
let stateSyncCallback: ((next: SamayState) => void) | null = null;
let flushInFlight = false;

function emit(patch: Partial<OfflineSyncSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) {
    listener(snapshot);
  }
}

async function hydratePendingQueue() {
  const items = await readQueueFromStorage();
  emit({ pendingActions: items });
}

export async function enqueueOfflineAction(params: {
  label: string;
  url: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
}): Promise<QueuedOfflineAction> {
  const action: QueuedOfflineAction = {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: params.label,
    url: params.url,
    method: params.method,
    body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
    createdAt: new Date().toISOString(),
    retries: 0,
  };
  await writeActionToStorage(action);
  const items = await readQueueFromStorage();
  emit({ pendingActions: items });
  return action;
}

export async function removeQueuedAction(id: string): Promise<void> {
  await deleteActionFromStorage(id);
  const items = await readQueueFromStorage();
  emit({ pendingActions: items });
}

export async function clearOfflineQueue(): Promise<void> {
  const items = await readQueueFromStorage();
  for (const item of items) {
    await deleteActionFromStorage(item.id);
  }
  emit({ pendingActions: [], lastSyncError: null });
}

export async function flushOfflineQueue(): Promise<{ syncedCount: number }> {
  if (flushInFlight) return { syncedCount: 0 };
  const pending = await readQueueFromStorage();
  if (pending.length === 0) {
    return { syncedCount: 0 };
  }

  flushInFlight = true;
  emit({ isSyncing: true, lastSyncError: null });
  let syncedCount = 0;
  let latestServerState: SamayState | null = null;

  try {
    for (const action of pending) {
      try {
        const res = await fetch(action.url, {
          method: action.method,
          headers: { 'Content-Type': 'application/json' },
          body: action.body,
        });

        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)) {
          // Succeeded or permanent client-side conflict -> dequeue
          const data = (await res.json().catch(() => null)) as { state?: SamayState } | null;
          if (res.ok) {
            syncedCount += 1;
            if (data?.state) latestServerState = data.state;
          }
          await deleteActionFromStorage(action.id);
        } else {
          // Transient 5xx / rate limit -> retain for retry
          await writeActionToStorage({
            ...action,
            retries: action.retries + 1,
            lastError: `Server returned HTTP ${res.status}`,
          });
          emit({ lastSyncError: `Deferred "${action.label}" (HTTP ${res.status})` });
          break;
        }
      } catch (err) {
        // Network still unreachable
        await writeActionToStorage({
          ...action,
          retries: action.retries + 1,
          lastError: err instanceof Error ? err.message : 'Network unreachable',
        });
        emit({ isOnline: false, lastSyncError: 'Waiting for network connectivity...' });
        break;
      }
    }

    if (syncedCount > 0) {
      try {
        const ackRes = await fetch('/api/sync/ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ syncedCount }),
        });
        if (ackRes.ok) {
          const ackData = (await ackRes.json()) as { state?: SamayState };
          if (ackData.state) latestServerState = ackData.state;
        }
      } catch {
        // ignore ack failure
      }

      if (!latestServerState) {
        try {
          const freshRes = await fetch('/api/state', { cache: 'no-store' });
          if (freshRes.ok) {
            latestServerState = (await freshRes.json()) as SamayState;
          }
        } catch {
          // ignore
        }
      }

      if (latestServerState) {
        await cacheSamayState(latestServerState);
        stateSyncCallback?.(latestServerState);
      }

      emit({
        isOnline: true,
        lastSyncedAt: new Date().toISOString(),
        lastSyncError: null,
      });
    }
  } finally {
    const remaining = await readQueueFromStorage();
    flushInFlight = false;
    emit({ isSyncing: false, pendingActions: remaining });
  }

  return { syncedCount };
}

export function startBackgroundSyncWorker(onSyncedState: (next: SamayState) => void): () => void {
  stateSyncCallback = onSyncedState;
  void hydratePendingQueue();

  // Detect active Service Worker registration
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.ready
      .then(() => emit({ serviceWorkerReady: true }))
      .catch(() => {});
  }

  const handleOnline = () => {
    emit({ isOnline: true });
    workerInstance?.postMessage({ type: 'CHECK_NOW' });
    void flushOfflineQueue();
  };

  const handleOffline = () => {
    emit({ isOnline: false });
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  try {
    workerInstance = new Worker(new URL('../workers/syncWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (event: MessageEvent<{ type?: string; online?: boolean }>) => {
      if (event.data?.type === 'CONNECTIVITY' && typeof event.data.online === 'boolean') {
        emit({ isOnline: event.data.online });
      } else if (event.data?.type === 'FLUSH_QUEUE') {
        void flushOfflineQueue();
      }
    };
    workerInstance.postMessage({ type: 'START' });
  } catch {
    // Fallback if worker fails in restricted environment
    const fallbackTimer = setInterval(() => {
      if (navigator.onLine) {
        void flushOfflineQueue();
      }
    }, 10000);
    return () => {
      clearInterval(fallbackTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }

  return () => {
    workerInstance?.postMessage({ type: 'STOP' });
    workerInstance?.terminate();
    workerInstance = null;
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}

export function triggerManualSync(): void {
  workerInstance?.postMessage({ type: 'CHECK_NOW' });
  void flushOfflineQueue();
}

export function useOfflineSyncStatus() {
  const [status, setStatus] = useState<OfflineSyncSnapshot>(snapshot);

  useEffect(() => {
    listeners.add(setStatus);
    setStatus(snapshot);
    void hydratePendingQueue();
    return () => {
      listeners.delete(setStatus);
    };
  }, []);

  return {
    ...status,
    triggerSyncNow: triggerManualSync,
    removeAction: removeQueuedAction,
    clearQueue: clearOfflineQueue,
  };
}
