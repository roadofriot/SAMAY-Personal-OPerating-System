import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

interface ToastContextValue {
  notify: (toast: Omit<ToastItem, 'id'> & { durationMs?: number }) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
  dismiss: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    ({
      title,
      description,
      tone,
      durationMs = 4200,
    }: Omit<ToastItem, 'id'> & { durationMs?: number }) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      if (durationMs > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, durationMs);
      }
    },
    []
  );

  const value = useMemo(() => ({ notify, dismiss }), [notify, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed samay-safe-toast-top z-[70] flex flex-col gap-2 w-80 max-w-[calc(100vw-1.5rem)] pointer-events-none"
        >
          {toasts.map((toast) => {
            const Icon =
              toast.tone === 'success'
                ? CheckCircle2
                : toast.tone === 'warning'
                ? AlertTriangle
                : toast.tone === 'error'
                ? XCircle
                : Info;
            const iconColor =
              toast.tone === 'success'
                ? 'text-emerald-600 dark:text-emerald-400'
                : toast.tone === 'warning'
                ? 'text-amber-600 dark:text-amber-400'
                : toast.tone === 'error'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-[#0E3A5D] dark:text-sky-400';

            return (
              <div
                key={toast.id}
                role="status"
                className="pointer-events-auto samay-glass rounded-2xl px-3.5 py-3 shadow-xl border border-slate-200/80 dark:border-emerald-400/20 flex items-start gap-2.5"
              >
                <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900 dark:text-emerald-50 leading-snug">
                    {toast.title}
                  </p>
                  {toast.description && (
                    <p className="text-[11px] text-slate-600 dark:text-emerald-200/75 leading-snug">
                      {toast.description}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  aria-label="Dismiss notification"
                  className="min-w-[32px] min-h-[32px] -mr-1.5 -mt-1.5 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-800 dark:hover:text-emerald-100 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}
