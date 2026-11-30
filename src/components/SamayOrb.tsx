interface SamayOrbProps {
  theme: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  level?: number; // 0..1 audio energy
  status?: 'idle' | 'connecting' | 'listening' | 'speaking';
  onClick?: () => void;
}

export function SamayOrb({
  theme,
  size = 'md',
  level = 0,
  status = 'idle',
  onClick,
}: SamayOrbProps) {
  const isDark = theme === 'dark';
  const clampedLevel = Math.max(0, Math.min(1, level));

  const sizeClass =
    size === 'sm'
      ? 'w-11 h-11'
      : size === 'lg'
      ? 'w-32 h-32 sm:w-36 sm:h-36'
      : 'w-20 h-20 sm:w-24 sm:h-24';

  const scale = 1 + clampedLevel * (size === 'lg' ? 0.14 : 0.08);
  const activePulse = status === 'listening' || status === 'speaking';

  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={onClick ? 'Open SAMAY Live Voice' : undefined}
      className={`relative inline-flex items-center justify-center select-none ${
        onClick ? 'cursor-pointer group focus:outline-none' : ''
      }`}
    >
      {/* Ambient outer halo */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute rounded-full blur-2xl transition-all duration-300 ${
          size === 'lg' ? '-inset-8' : size === 'md' ? '-inset-5' : '-inset-2'
        } ${
          isDark
            ? 'bg-[radial-gradient(circle,rgba(16,185,129,0.48)_0%,rgba(6,78,59,0.18)_52%,transparent_76%)]'
            : 'bg-[radial-gradient(circle,rgba(37,99,235,0.34)_0%,rgba(56,189,248,0.22)_52%,transparent_76%)]'
        }`}
        style={{
          transform: `scale(${1 + clampedLevel * 0.32})`,
          opacity: activePulse ? 0.95 : 0.72,
        }}
      />

      {/* Reactive ripple rings during live voice */}
      {activePulse && (
        <>
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 rounded-full border animate-pulse-ring ${
              isDark ? 'border-emerald-300/50' : 'border-sky-400/55'
            }`}
          />
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 rounded-full border animate-pulse-ring ${
              isDark ? 'border-teal-300/35' : 'border-blue-500/40'
            }`}
            style={{ animationDelay: '0.9s' }}
          />
        </>
      )}

      {/* Main 3D Glass / Aurora Sphere */}
      <div
        className={`relative ${sizeClass} rounded-full overflow-hidden animate-orb-float transition-transform duration-150 ${
          isDark
            ? 'shadow-[0_24px_60px_-10px_rgba(16,185,129,0.55),inset_0_0_24px_rgba(167,243,208,0.35)] border border-emerald-300/35'
            : 'shadow-[0_24px_48px_-12px_rgba(14,58,93,0.42),inset_0_0_20px_rgba(186,230,253,0.5)] border border-white/65'
        }`}
        style={{
          transform: `scale(${scale})`,
          background: isDark
            ? 'radial-gradient(circle at 36% 30%, #2dd4bf 0%, #065f46 38%, #042f2e 68%, #020c09 100%)'
            : 'radial-gradient(circle at 32% 28%, #93c5fd 0%, #2563eb 34%, #0e3a5d 68%, #041328 100%)',
        }}
      >
        {/* Rotating internal fluid light ribbons */}
        <div
          aria-hidden="true"
          className="absolute -inset-4 animate-aurora-spin opacity-80"
          style={{
            background: isDark
              ? 'conic-gradient(from 40deg, transparent 0deg, rgba(167,243,208,0.65) 70deg, transparent 150deg, rgba(52,211,153,0.55) 235deg, transparent 320deg)'
              : 'conic-gradient(from 30deg, transparent 0deg, rgba(125,211,252,0.75) 65deg, transparent 155deg, rgba(59,130,246,0.65) 240deg, transparent 330deg)',
            filter: 'blur(10px)',
          }}
        />

        <div
          aria-hidden="true"
          className="absolute -inset-2 animate-aurora-counter opacity-75"
          style={{
            background: isDark
              ? 'radial-gradient(ellipse 65% 32% at 54% 58%, rgba(236,253,245,0.85) 0%, rgba(52,211,153,0.32) 48%, transparent 75%)'
              : 'radial-gradient(ellipse 62% 38% at 58% 54%, rgba(186,230,253,0.92) 0%, rgba(37,99,235,0.35) 52%, transparent 78%)',
            filter: 'blur(6px)',
          }}
        />

        {/* Core bright focal bloom */}
        <div
          aria-hidden="true"
          className="absolute inset-0 transition-opacity duration-200"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 52% 52%, rgba(255,255,255,0.85) 0%, rgba(110,231,183,0.45) 18%, transparent 50%)'
              : 'radial-gradient(circle at 55% 48%, rgba(224,242,254,0.85) 0%, rgba(56,189,248,0.4) 24%, transparent 56%)',
            opacity: 0.55 + clampedLevel * 0.45,
          }}
        />

        {/* Upper-left glass specular reflection */}
        <div
          aria-hidden="true"
          className="absolute top-[9%] left-[14%] w-[44%] h-[28%] rounded-full rotate-[-24deg]"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0.08) 100%)',
            filter: 'blur(1.5px)',
          }}
        />

        {/* Subtle lower-right rim reflection */}
        <div
          aria-hidden="true"
          className="absolute bottom-[8%] right-[12%] w-[36%] h-[16%] rounded-full rotate-[-22deg]"
          style={{
            background: isDark
              ? 'linear-gradient(0deg, rgba(167,243,208,0.42) 0%, transparent 100%)'
              : 'linear-gradient(0deg, rgba(147,197,253,0.48) 0%, transparent 100%)',
            filter: 'blur(2px)',
          }}
        />
      </div>
    </Wrapper>
  );
}
