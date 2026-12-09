import { Moon, Sun } from 'lucide-react';

interface PlayfulThemeToggleProps {
  theme: 'light' | 'dark';
  onToggle: () => void;
}

export function PlayfulThemeToggle({ theme, onToggle }: PlayfulThemeToggleProps) {
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
      className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] md:w-8 md:h-8 rounded-xl md:rounded-lg flex items-center justify-center border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-700 dark:text-emerald-200 hover:bg-slate-100 dark:hover:bg-emerald-500/15 hover:text-slate-950 dark:hover:text-emerald-50 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-emerald-400 shrink-0 cursor-pointer"
    >
      {isDark ? (
        <Sun className="w-[18px] h-[18px] md:w-4 md:h-4 transition-transform duration-300 rotate-0 hover:rotate-45" />
      ) : (
        <Moon className="w-[18px] h-[18px] md:w-4 md:h-4 transition-transform duration-300 rotate-0 hover:-rotate-12" />
      )}
    </button>
  );
}
