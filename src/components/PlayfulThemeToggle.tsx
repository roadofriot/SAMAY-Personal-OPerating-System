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
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Switch to Day theme' : 'Switch to Night theme'}
      title={isDark ? 'Night Mode — Click for Sunny Day' : 'Day Mode — Click for Starry Night'}
      className={`group relative inline-flex items-center w-[72px] h-9 rounded-full p-1 transition-all duration-500 ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-emerald-400 shrink-0 cursor-pointer overflow-hidden shadow-inner ${
        isDark
          ? 'bg-gradient-to-r from-[#041C15] via-[#0B3B2B] to-[#0E2942] border border-emerald-400/30 shadow-[inset_0_2px_8px_rgba(0,0,0,0.65)]'
          : 'bg-gradient-to-r from-[#5AB9FA] via-[#8AD4FF] to-[#BAE6FD] border border-sky-300/80 shadow-[inset_0_2px_8px_rgba(14,116,144,0.2)]'
      }`}
    >
      {/* Night sky twinkling stars */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          isDark ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <span className="absolute top-2 left-3 w-1 h-1 rounded-full bg-emerald-200 animate-twinkle" />
        <span
          className="absolute bottom-2 left-5 w-1.5 h-1.5 rounded-full bg-amber-100 animate-twinkle"
          style={{ animationDelay: '0.6s' }}
        />
        <span
          className="absolute top-3.5 left-8 w-1 h-1 rounded-full bg-teal-200 animate-twinkle"
          style={{ animationDelay: '1.1s' }}
        />
        <span
          className="absolute top-1.5 left-6 w-0.5 h-0.5 rounded-full bg-white animate-twinkle"
          style={{ animationDelay: '1.5s' }}
        />
      </span>

      {/* Day sky drifting fluffy clouds */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-all duration-500 ${
          isDark ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'
        }`}
      >
        <span className="absolute bottom-1.5 right-2.5 w-5 h-2 rounded-full bg-white/90 shadow-sm animate-cloud-drift" />
        <span className="absolute bottom-2.5 right-3.5 w-3 h-2.5 rounded-full bg-white/95 animate-cloud-drift" />
        <span
          className="absolute top-2 right-5 w-3.5 h-1.5 rounded-full bg-white/75 animate-cloud-drift"
          style={{ animationDelay: '0.8s' }}
        />
      </span>

      {/* Sliding celestial orb (Sun <-> Crescent Moon) */}
      <span
        className={`relative z-10 flex items-center justify-center w-7 h-7 rounded-full transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
          isDark
            ? 'translate-x-[36px] bg-gradient-to-br from-[#D1FAE5] via-[#6EE7B7] to-[#10B981] shadow-[0_0_14px_rgba(52,211,153,0.75)] rotate-0'
            : 'translate-x-0 bg-gradient-to-br from-[#FEF08A] via-[#FACC15] to-[#F59E0B] shadow-[0_0_14px_rgba(250,204,21,0.85)] rotate-180'
        }`}
      >
        {isDark ? (
          /* Crescent moon craters & shadow bite */
          <span className="relative block w-full h-full rounded-full overflow-hidden">
            <span className="absolute -top-0.5 -left-1 w-4.5 h-4.5 rounded-full bg-[#093225] transition-transform duration-500" />
            <span className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-700/30" />
            <span className="absolute top-2 right-1 w-1 h-1 rounded-full bg-emerald-700/25" />
          </span>
        ) : (
          /* Warm golden sun core */
          <span className="relative block w-3.5 h-3.5 rounded-full bg-[#FEF9C3]/85 ring-2 ring-amber-200/70 group-hover:scale-110 transition-transform" />
        )}
      </span>
    </button>
  );
}
