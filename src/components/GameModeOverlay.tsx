import { useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import type { ReminderItem, SamayState, ScheduledNotification } from '../../shared/types';
import { samayApi } from '../lib/api';

interface GameModeOverlayProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onRestoreFullView: () => void;
}

const ORB_SIZE = 50;
const MARGIN = 14;

function playUrgentChime() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(659.25, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(987.77, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.1, ctx.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    window.setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch {
    // audio context blocked before interaction
  }
}

export function GameModeOverlay({
  state,
  onStateChange,
  onRestoreFullView,
}: GameModeOverlayProps) {
  const isDark = state.settings.theme === 'dark';

  // Initial bottom-right position for the 50px draggable orb
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const h = typeof window !== 'undefined' ? window.innerHeight : 768;
    return {
      x: Math.max(MARGIN, w - ORB_SIZE - 24),
      y: Math.max(MARGIN, h - ORB_SIZE - 24),
    };
  });
  const [dragging, setDragging] = useState(false);
  const [showHint, setShowHint] = useState(true);
  const [activeAlert, setActiveAlert] = useState<{
    id: string;
    kind: 'notification' | 'reminder';
    title: string;
    body: string;
    urgency: 'low' | 'medium' | 'high' | 'critical';
  } | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<number>(0);

  // Fade subtle restore hint gently after 4.5s so Game Mode stays ultra-clean
  useEffect(() => {
    const t = window.setTimeout(() => setShowHint(false), 4500);
    return () => window.clearTimeout(t);
  }, []);

  // Clamp orb inside viewport when screen rotates or resizes
  useEffect(() => {
    const onResize = () => {
      setPos((prev) => ({
        x: Math.min(Math.max(MARGIN, prev.x), Math.max(MARGIN, window.innerWidth - ORB_SIZE - MARGIN)),
        y: Math.min(Math.max(MARGIN, prev.y), Math.max(MARGIN, window.innerHeight - ORB_SIZE - MARGIN)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Lightweight background sync every 20s so server-polled urgent messages arrive in Game Mode
  useEffect(() => {
    const syncId = window.setInterval(() => {
      if (!state.pollingEnabled || (state.pollSources?.length ?? 0) === 0) return;
      void samayApi
        .getState()
        .then((fresh) => onStateChange(fresh))
        .catch(() => {});
    }, 20_000);
    return () => window.clearInterval(syncId);
  }, [state.pollingEnabled, state.pollSources?.length, onStateChange]);

  // Watch for due urgent notifications & reminders even during Game Mode
  useEffect(() => {
    const checkDue = () => {
      const now = Date.now();
      const dueNotif: ScheduledNotification | undefined = (state.notifications ?? []).find(
        (n) =>
          !n.delivered &&
          !n.dismissed &&
          (n.urgency === 'critical' || n.urgency === 'high') &&
          new Date(n.scheduledFor).getTime() <= now
      );
      if (dueNotif) {
        setActiveAlert({
          id: dueNotif.id,
          kind: 'notification',
          title: dueNotif.title,
          body: dueNotif.body,
          urgency: dueNotif.urgency,
        });
        playUrgentChime();
        void samayApi
          .updateNotification(dueNotif.id, { delivered: true })
          .then(({ state: next }) => onStateChange(next))
          .catch(() => {});
        return;
      }

      if (state.privacyConsent?.allowReminders) {
        const dueRem: ReminderItem | undefined = (state.reminders ?? []).find(
          (r) => !r.completed && !r.triggered && new Date(r.dueAt).getTime() <= now
        );
        if (dueRem) {
          setActiveAlert({
            id: dueRem.id,
            kind: 'reminder',
            title: 'SAMAY Reminder',
            body: dueRem.title,
            urgency: 'high',
          });
          playUrgentChime();
          void samayApi
            .updateReminder(dueRem.id, { triggered: true })
            .then(({ state: next }) => onStateChange(next))
            .catch(() => {});
        }
      }
    };

    checkDue();
    const id = window.setInterval(checkDue, 8_000);
    return () => window.clearInterval(id);
  }, [state.notifications, state.reminders, state.privacyConsent?.allowReminders, onStateChange]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) >= 6) {
      drag.moved = true;
    }
    const maxX = Math.max(MARGIN, window.innerWidth - ORB_SIZE - MARGIN);
    const maxY = Math.max(MARGIN, window.innerHeight - ORB_SIZE - MARGIN);
    setPos({
      x: Math.min(maxX, Math.max(MARGIN, drag.originX + dx)),
      y: Math.min(maxY, Math.max(MARGIN, drag.originY + dy)),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // already released
    }
    const wasTap = !drag.moved;
    dragRef.current = null;
    setDragging(false);

    if (wasTap) {
      const now = Date.now();
      if (now - lastTapRef.current < 380) {
        lastTapRef.current = 0;
        onRestoreFullView();
      } else {
        lastTapRef.current = now;
        setShowHint(true);
        window.setTimeout(() => setShowHint(false), 2600);
      }
    }
  };

  const pendingUrgentCount = (state.notifications ?? []).filter(
    (n) => !n.dismissed && (n.urgency === 'critical' || n.urgency === 'high')
  ).length;

  return (
    <div
      className="fixed inset-0 z-[90] overflow-hidden select-none bg-[#030B08]/95 dark:bg-[#020806]/95"
      aria-label="SAMAY Game Mode Overlay"
    >
      {/* Subtle non-intrusive urgent notification banner during Game Mode */}
      {activeAlert && (
        <div className="fixed top-4 right-4 z-[105] w-72 rounded-2xl bg-[#071913]/90 backdrop-blur-xl border border-emerald-400/35 text-emerald-50 p-3 shadow-2xl space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold">
              <Bell className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span
                className={
                  activeAlert.urgency === 'critical' ? 'text-rose-300' : 'text-amber-300'
                }
              >
                {activeAlert.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (activeAlert.kind === 'notification') {
                  void samayApi
                    .updateNotification(activeAlert.id, { dismissed: true })
                    .then(({ state: next }) => onStateChange(next))
                    .catch(() => {});
                }
                setActiveAlert(null);
              }}
              aria-label="Dismiss notification"
              className="p-0.5 text-emerald-200/60 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-emerald-50/90 leading-snug">{activeAlert.body}</p>
        </div>
      )}

      {/* Ultra-minimal fading gesture hint */}
      <div
        className={`pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-[95] px-3.5 py-1.5 rounded-full bg-white/8 backdrop-blur-md border border-white/10 text-[11px] text-emerald-100/80 transition-opacity duration-500 whitespace-nowrap ${
          showHint ? 'opacity-90' : 'opacity-20'
        }`}
      >
        Game Mode · Drag orb anywhere · Double-tap orb to restore SAMAY
      </div>

      {/* Semi-Transparent, Draggable 50px Floating SAMAY Orb (always on top) */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={onRestoreFullView}
        aria-label="SAMAY Game Mode Orb — Drag to move, double-tap to restore full view"
        title="Drag to move · Double-tap or double-click to restore SAMAY"
        style={{
          width: `${ORB_SIZE}px`,
          height: `${ORB_SIZE}px`,
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        }}
        className={`fixed top-0 left-0 z-[100] rounded-full touch-none cursor-grab active:cursor-grabbing flex items-center justify-center transition-opacity duration-200 focus:outline-none ${
          dragging ? 'opacity-95 scale-105' : 'opacity-60 hover:opacity-95'
        }`}
      >
        {/* Soft aura glow */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-2 rounded-full blur-md opacity-70"
          style={{
            background: isDark
              ? 'radial-gradient(circle, rgba(16,185,129,0.55) 0%, transparent 72%)'
              : 'radial-gradient(circle, rgba(56,189,248,0.55) 0%, transparent 72%)',
          }}
        />

        {/* Exact 50px Glass Aurora Sphere */}
        <span
          aria-hidden="true"
          className="relative w-[50px] h-[50px] rounded-full overflow-hidden border border-white/45 shadow-[0_10px_28px_rgba(16,185,129,0.45)] flex items-center justify-center"
          style={{
            background: isDark
              ? 'radial-gradient(circle at 35% 30%, #2dd4bf 0%, #065f46 44%, #021a14 100%)'
              : 'radial-gradient(circle at 35% 30%, #93c5fd 0%, #2563eb 42%, #0b2948 100%)',
          }}
        >
          <span
            className="absolute -inset-2 animate-aurora-spin opacity-80"
            style={{
              background: isDark
                ? 'conic-gradient(from 40deg, transparent 0deg, rgba(167,243,208,0.75) 75deg, transparent 170deg, rgba(52,211,153,0.6) 260deg, transparent 340deg)'
                : 'conic-gradient(from 30deg, transparent 0deg, rgba(186,230,253,0.8) 75deg, transparent 170deg, rgba(96,165,250,0.65) 260deg, transparent 340deg)',
              filter: 'blur(4px)',
            }}
          />
          <span
            className="absolute top-[12%] left-[18%] w-[42%] h-[26%] rounded-full rotate-[-22deg]"
            style={{
              background:
                'linear-gradient(180deg, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0.05) 100%)',
            }}
          />
        </span>

        {/* Urgent notification / active poller micro-indicator */}
        {pendingUrgentCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-mono font-bold flex items-center justify-center shadow">
            {pendingUrgentCount > 9 ? '9+' : pendingUrgentCount}
          </span>
        ) : (
          state.pollingEnabled &&
          (state.pollSources?.length ?? 0) > 0 && (
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#030B08] animate-pulse" />
          )
        )}
      </button>
    </div>
  );
}
