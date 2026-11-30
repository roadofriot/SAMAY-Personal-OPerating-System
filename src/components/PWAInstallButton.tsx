import { useState } from 'react';
import { CheckCircle2, Download, Share2, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { canInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>Installed as App</span>
      </span>
    );
  }

  if (canInstall) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 text-[11px] font-semibold shadow-sm hover:opacity-95 transition-opacity cursor-pointer shrink-0'
            : 'inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'Install' : 'Install SAMAY App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowIosGuide((v) => !v)}
          className={
            compact
              ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full samay-card text-[11px] font-semibold text-slate-700 dark:text-emerald-100 cursor-pointer'
              : 'inline-flex items-center gap-2 px-3.5 py-2 rounded-xl samay-card text-xs font-semibold text-slate-700 dark:text-emerald-100 cursor-pointer'
          }
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Install on iOS</span>
        </button>

        {showIosGuide && (
          <div className="absolute right-0 mt-2 w-64 rounded-2xl samay-glass p-3.5 shadow-xl z-40 border border-slate-200/80 dark:border-emerald-400/25 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900 dark:text-emerald-50">
                Add SAMAY to Home Screen
              </span>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                aria-label="Close install instructions"
                className="text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-emerald-200/80 leading-relaxed">
              Tap the <strong>Share</strong> icon in Safari, then select{' '}
              <strong>Add to Home Screen</strong> to launch SAMAY offline as a full-screen mobile app.
            </p>
          </div>
        )}
      </div>
    );
  }

  if (compact) return null;

  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl samay-card text-xs text-slate-600 dark:text-emerald-200/80">
      <Download className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
      <span>PWA Ready · Use browser menu to Install App</span>
    </span>
  );
}
