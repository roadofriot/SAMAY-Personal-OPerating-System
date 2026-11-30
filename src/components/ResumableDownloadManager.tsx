import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  HardDriveDownload,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';

export interface ResumableDownloadTask {
  id: string;
  fileId: string;
  fileName: string;
  mimeType: string;
  url: string;
  totalBytes: number;
  bytesReceived: number;
  chunksCompleted: number;
  status: 'downloading' | 'paused' | 'completed' | 'error';
  error?: string;
  updatedAt: string;
}

interface StoredDownloadRecord {
  meta: ResumableDownloadTask;
  chunks: ArrayBuffer[];
}

const DL_DB_NAME = 'samay-downloads-db';
const DL_DB_VERSION = 1;
const DL_STORE = 'transfers';

let dlDbPromise: Promise<IDBDatabase | null> | null = null;

function openDownloadsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dlDbPromise) return dlDbPromise;
  dlDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DL_DB_NAME, DL_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DL_STORE)) {
          db.createObjectStore(DL_STORE, { keyPath: 'meta.id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dlDbPromise;
}

async function saveTransferRecord(record: StoredDownloadRecord): Promise<void> {
  const db = await openDownloadsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DL_STORE, 'readwrite');
      tx.objectStore(DL_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function loadAllTransfers(): Promise<StoredDownloadRecord[]> {
  const db = await openDownloadsDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(DL_STORE, 'readonly');
      const req = tx.objectStore(DL_STORE).getAll();
      req.onsuccess = () => resolve((req.result as StoredDownloadRecord[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function deleteTransferRecord(id: string): Promise<void> {
  const db = await openDownloadsDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(DL_STORE, 'readwrite');
      tx.objectStore(DL_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function parseTotalFromContentRange(header: string | null): number | null {
  if (!header) return null;
  const m = /bytes\s+\d+-\d+\/(\d+)/i.exec(header);
  return m ? parseInt(m[1], 10) : null;
}

interface ResumableDownloadManagerProps {
  open: boolean;
  onClose: () => void;
  queuedTrigger: { fileId: string; fileName: string; mimeType?: string; nonce: number } | null;
  onCountChange?: (activeCount: number, totalCount: number) => void;
}

export function ResumableDownloadManager({
  open,
  onClose,
  queuedTrigger,
  onCountChange,
}: ResumableDownloadManagerProps) {
  const [tasks, setTasks] = useState<ResumableDownloadTask[]>([]);
  const chunksMapRef = useRef<Map<string, ArrayBuffer[]>>(new Map());
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const pausedFlagsRef = useRef<Set<string>>(new Set());

  // Hydrate persisted resumable downloads from IndexedDB on mount
  useEffect(() => {
    void loadAllTransfers().then((records) => {
      const restored: ResumableDownloadTask[] = [];
      for (const rec of records) {
        chunksMapRef.current.set(rec.meta.id, rec.chunks || []);
        restored.push({
          ...rec.meta,
          // Any interrupted download from a prior reload resumes cleanly as paused
          status: rec.meta.status === 'downloading' ? 'paused' : rec.meta.status,
        });
      }
      restored.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      setTasks(restored);
    });
  }, []);

  useEffect(() => {
    const active = tasks.filter((t) => t.status === 'downloading' || t.status === 'paused').length;
    onCountChange?.(active, tasks.length);
  }, [tasks, onCountChange]);

  const updateTask = useCallback((nextTask: ResumableDownloadTask, persistChunks = true) => {
    setTasks((prev) => {
      const exists = prev.some((t) => t.id === nextTask.id);
      const updated = exists
        ? prev.map((t) => (t.id === nextTask.id ? nextTask : t))
        : [nextTask, ...prev];
      return updated;
    });
    if (persistChunks) {
      const chunks = chunksMapRef.current.get(nextTask.id) ?? [];
      void saveTransferRecord({ meta: nextTask, chunks });
    }
  }, []);

  const triggerBrowserSave = useCallback((task: ResumableDownloadTask) => {
    const parts = chunksMapRef.current.get(task.id);
    if (!parts || parts.length === 0) return;
    const blob = new Blob(parts, { type: task.mimeType || 'application/octet-stream' });
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = task.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
  }, []);

  const runChunkedDownload = useCallback(
    async (taskSeed: ResumableDownloadTask) => {
      pausedFlagsRef.current.delete(taskSeed.id);
      const controller = new AbortController();
      controllersRef.current.set(taskSeed.id, controller);

      let current: ResumableDownloadTask = {
        ...taskSeed,
        status: 'downloading',
        error: undefined,
        updatedAt: new Date().toISOString(),
      };
      updateTask(current, false);

      const existingChunks = chunksMapRef.current.get(current.id) ?? [];
      chunksMapRef.current.set(current.id, existingChunks);

      // Adaptive chunk size: 64 KB standard (or smaller slices for small files so Range resume is clearly visible)
      let chunkSize = 65_536;

      try {
        while (true) {
          if (pausedFlagsRef.current.has(current.id) || controller.signal.aborted) {
            current = { ...current, status: 'paused', updatedAt: new Date().toISOString() };
            updateTask(current, true);
            return;
          }

          const startByte = current.bytesReceived;
          const endByte =
            current.totalBytes > 0
              ? Math.min(current.totalBytes - 1, startByte + chunkSize - 1)
              : startByte + chunkSize - 1;

          const res = await fetch(current.url, {
            method: 'GET',
            headers: {
              Range: `bytes=${startByte}-${endByte}`,
            },
            cache: 'no-store',
            signal: controller.signal,
          });

          if (!res.ok && res.status !== 206) {
            throw new Error(`HTTP ${res.status} while fetching range ${startByte}-${endByte}`);
          }

          const contentRange = res.headers.get('Content-Range');
          const totalHeader =
            parseTotalFromContentRange(contentRange) ??
            Number(res.headers.get('X-Total-Bytes') || 0);
          const contentType = res.headers.get('Content-Type') || current.mimeType;

          const arrayBuf = await res.arrayBuffer();
          const receivedLen = arrayBuf.byteLength;

          if (res.status === 200 && startByte === 0) {
            // Server returned full content in one shot
            chunksMapRef.current.set(current.id, [arrayBuf]);
            const finalTask: ResumableDownloadTask = {
              ...current,
              mimeType: contentType,
              totalBytes: receivedLen,
              bytesReceived: receivedLen,
              chunksCompleted: 1,
              status: 'completed',
              updatedAt: new Date().toISOString(),
            };
            updateTask(finalTask, true);
            triggerBrowserSave(finalTask);
            return;
          }

          existingChunks.push(arrayBuf);
          const nextTotal = totalHeader > 0 ? totalHeader : Math.max(current.totalBytes, startByte + receivedLen);
          const nextReceived = startByte + receivedLen;

          // Adjust chunk size gracefully for multi-chunk visual feedback on large files
          if (nextTotal > 256_000) {
            chunkSize = 98_304;
          } else if (nextTotal > 0 && nextTotal < 65_536) {
            chunkSize = Math.max(4096, Math.ceil(nextTotal / 6));
          }

          const isComplete = nextTotal > 0 && nextReceived >= nextTotal;

          current = {
            ...current,
            mimeType: contentType,
            totalBytes: nextTotal,
            bytesReceived: nextReceived,
            chunksCompleted: current.chunksCompleted + 1,
            status: isComplete ? 'completed' : 'downloading',
            updatedAt: new Date().toISOString(),
          };
          updateTask(current, true);

          if (isComplete || receivedLen === 0) {
            if (isComplete) {
              triggerBrowserSave(current);
            }
            return;
          }

          // Brief yield between Range chunks so user Pause clicks register instantaneously
          await new Promise((r) => setTimeout(r, 85));
        }
      } catch (err) {
        if (pausedFlagsRef.current.has(current.id) || (err instanceof DOMException && err.name === 'AbortError')) {
          current = { ...current, status: 'paused', updatedAt: new Date().toISOString() };
          updateTask(current, true);
          return;
        }
        current = {
          ...current,
          status: 'error',
          error: err instanceof Error ? err.message : 'Download interrupted',
          updatedAt: new Date().toISOString(),
        };
        updateTask(current, true);
      } finally {
        controllersRef.current.delete(current.id);
      }
    },
    [triggerBrowserSave, updateTask]
  );

  const startDownload = useCallback(
    (fileId: string, fileName: string, mimeType = 'application/octet-stream') => {
      const id = `dl-${fileId}-${Date.now()}`;
      const task: ResumableDownloadTask = {
        id,
        fileId,
        fileName,
        mimeType,
        url: `/api/files/${encodeURIComponent(fileId)}/download`,
        totalBytes: 0,
        bytesReceived: 0,
        chunksCompleted: 0,
        status: 'downloading',
        updatedAt: new Date().toISOString(),
      };
      chunksMapRef.current.set(id, []);
      void runChunkedDownload(task);
    },
    [runChunkedDownload]
  );

  // Trigger download from parent FilesWorkspaceView
  const lastNonceRef = useRef<number>(0);
  useEffect(() => {
    if (queuedTrigger && queuedTrigger.nonce !== lastNonceRef.current) {
      lastNonceRef.current = queuedTrigger.nonce;
      startDownload(queuedTrigger.fileId, queuedTrigger.fileName, queuedTrigger.mimeType);
    }
  }, [queuedTrigger, startDownload]);

  const pauseTask = (task: ResumableDownloadTask) => {
    pausedFlagsRef.current.add(task.id);
    controllersRef.current.get(task.id)?.abort();
    updateTask({ ...task, status: 'paused', updatedAt: new Date().toISOString() }, true);
  };

  const resumeTask = (task: ResumableDownloadTask) => {
    void runChunkedDownload(task);
  };

  const removeTask = (id: string) => {
    pausedFlagsRef.current.add(id);
    controllersRef.current.get(id)?.abort();
    chunksMapRef.current.delete(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
    void deleteTransferRecord(id);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-x-3 bottom-3 sm:left-auto sm:right-4 sm:bottom-4 sm:w-[440px] z-40 samay-glass rounded-3xl border border-slate-200/80 dark:border-emerald-400/25 shadow-2xl overflow-hidden flex flex-col max-h-[70vh]">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shrink-0">
            <HardDriveDownload className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-xs font-bold text-slate-900 dark:text-emerald-50">
              Resumable Download Manager
            </h2>
            <p className="text-[10px] text-slate-500 dark:text-emerald-200/70 truncate">
              HTTP Range (206 Partial Content) · Pause & Resume persisted locally
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close download manager"
          className="p-1.5 rounded-xl samay-card text-slate-500 hover:text-slate-900 dark:text-emerald-200 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quick Workspace Bundle Export Action */}
      <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-emerald-950/35 border-b border-slate-200/60 dark:border-emerald-400/10 flex items-center justify-between gap-2">
        <div className="text-[11px] text-slate-600 dark:text-emerald-200/80">
          Export full workspace bundle (~1.2 MB) with Pause/Resume
        </div>
        <button
          type="button"
          onClick={() =>
            startDownload(
              'workspace-bundle',
              'samay-workspace-bundle.json',
              'application/json'
            )
          }
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 text-[11px] font-semibold shrink-0 cursor-pointer hover:opacity-95"
        >
          <Archive className="w-3 h-3" />
          <span>Export Bundle</span>
        </button>
      </div>

      {/* Transfer List */}
      <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
        {tasks.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <Download className="w-6 h-6 mx-auto text-slate-400 dark:text-emerald-400/50" />
            <p className="text-xs font-medium text-slate-700 dark:text-emerald-100">
              No downloads yet
            </p>
            <p className="text-[11px] text-slate-500 dark:text-emerald-200/65">
              Click the Download icon on any workspace file or export the workspace bundle above.
            </p>
          </div>
        ) : (
          tasks.map((task) => {
            const pct =
              task.totalBytes > 0
                ? Math.min(100, Math.round((task.bytesReceived / task.totalBytes) * 100))
                : task.status === 'completed'
                ? 100
                : 0;

            return (
              <div
                key={task.id}
                className="rounded-2xl samay-card p-3 space-y-2 border border-slate-200/70 dark:border-emerald-400/15"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50 truncate">
                      {task.fileName}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-emerald-200/70">
                      {formatBytes(task.bytesReceived)} / {formatBytes(task.totalBytes)} ·{' '}
                      {pct}% · {task.chunksCompleted} Range chunk(s)
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {task.status === 'downloading' && (
                      <button
                        type="button"
                        onClick={() => pauseTask(task)}
                        title="Pause download"
                        className="p-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {(task.status === 'paused' || task.status === 'error') && (
                      <button
                        type="button"
                        onClick={() => resumeTask(task)}
                        title="Resume from saved byte offset"
                        className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        {task.status === 'error' ? (
                          <RotateCcw className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    {task.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => triggerBrowserSave(task)}
                        title="Save completed file again"
                        className="p-1.5 rounded-lg bg-sky-500/15 text-sky-700 dark:text-emerald-300 hover:bg-sky-500/25 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => removeTask(task.id)}
                      title="Remove from list"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-emerald-950 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      task.status === 'completed'
                        ? 'bg-emerald-500'
                        : task.status === 'paused'
                        ? 'bg-amber-500'
                        : task.status === 'error'
                        ? 'bg-rose-500'
                        : 'bg-[#1D63DC] dark:bg-emerald-400'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[10px]">
                  <span
                    className={`font-semibold uppercase tracking-wide ${
                      task.status === 'completed'
                        ? 'text-emerald-600 dark:text-emerald-300'
                        : task.status === 'paused'
                        ? 'text-amber-600 dark:text-amber-300'
                        : task.status === 'error'
                        ? 'text-rose-600 dark:text-rose-300'
                        : 'text-sky-600 dark:text-emerald-300'
                    }`}
                  >
                    {task.status === 'completed' ? (
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Completed & Saved
                      </span>
                    ) : task.status === 'paused' ? (
                      `Paused at byte ${task.bytesReceived.toLocaleString()}`
                    ) : task.status === 'error' ? (
                      task.error || 'Interrupted'
                    ) : (
                      'Streaming HTTP 206 Range...'
                    )}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
