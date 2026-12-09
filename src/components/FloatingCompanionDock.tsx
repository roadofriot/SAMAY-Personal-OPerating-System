import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Camera,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Gamepad2,
  Inbox,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  NavSection,
  ReminderItem,
  SamayState,
  ScheduledNotification,
} from '../../shared/types';
import { samayApi } from '../lib/api';
import { sendBrowserNotification } from '../lib/notifications';

interface FloatingCompanionDockProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onNavigate: (section: NavSection) => void;
  onTriggerCamera: (autoCapture: boolean) => void;
  onOpenVoiceGuide?: () => void;
}

type DockVisibility = 'hidden' | 'icon' | 'open';

const STORAGE_KEY = 'samay_side_dock_mode_v2';

function playGentleChime() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.48);
    window.setTimeout(() => ctx.close().catch(() => {}), 700);
  } catch {
    // ignore audio block
  }
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function FloatingCompanionDock({
  state,
  onStateChange,
  onNavigate,
  onTriggerCamera,
  onOpenVoiceGuide,
}: FloatingCompanionDockProps) {
  const [dockMode, setDockMode] = useState<DockVisibility>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'hidden' || saved === 'icon') return saved;
    } catch {
      // ignore
    }
    // Start tucked cleanly on the side edge so it never disturbs content or bottom navigation
    return 'hidden';
  });

  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [lastHeard, setLastHeard] = useState('');
  const [lastReply, setLastReply] = useState('');
  const [dockError, setDockError] = useState<string | null>(null);
  const [dueAlert, setDueAlert] = useState<ReminderItem | null>(null);
  const [dueNotif, setDueNotif] = useState<ScheduledNotification | null>(null);

  const listeningRef = useRef<boolean>(false);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const peakRmsRef = useRef<number>(0);
  const meterRafRef = useRef<number | null>(null);
  const segmentTimerRef = useRef<number | null>(null);

  const stealthMode = state.privacyConsent?.stealthGameMode ?? false;

  const updateDockMode = (next: DockVisibility) => {
    setDockMode(next);
    if (next === 'hidden' || next === 'icon') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        // ignore
      }
    }
  };

  // Lightweight 20s state refresh when background API polling is active
  useEffect(() => {
    if (!state.pollingEnabled || (state.pollSources?.length ?? 0) === 0) return;
    const syncId = window.setInterval(() => {
      void samayApi
        .getState()
        .then((fresh) => onStateChange(fresh))
        .catch(() => {});
    }, 20_000);
    return () => window.clearInterval(syncId);
  }, [state.pollingEnabled, state.pollSources?.length, onStateChange]);

  // Exact-time Reminder & Scheduled AI Urgency Notification Watcher
  useEffect(() => {
    const checkDue = () => {
      const now = Date.now();

      const readyNotif = (state.notifications ?? []).find(
        (n) => !n.delivered && !n.dismissed && new Date(n.scheduledFor).getTime() <= now
      );
      if (readyNotif) {
        setDueNotif(readyNotif);
        if (readyNotif.urgency === 'critical' || readyNotif.urgency === 'high') {
          playGentleChime();
        }
        sendBrowserNotification(readyNotif.title, {
          body: readyNotif.body,
          tag: `samay-notif-${readyNotif.id}`,
        });
        void samayApi
          .updateNotification(readyNotif.id, { delivered: true })
          .then(({ state: next }) => onStateChange(next))
          .catch(() => {});
      }

      if (!state.privacyConsent?.allowReminders) return;
      const due = state.reminders.find(
        (r) => !r.completed && !r.triggered && new Date(r.dueAt).getTime() <= now
      );
      if (due) {
        setDueAlert(due);
        playGentleChime();
        sendBrowserNotification('SAMAY Reminder', {
          body: due.title,
          tag: `samay-rem-${due.id}`,
        });
        void samayApi
          .updateReminder(due.id, { triggered: true })
          .then(({ state: next }) => onStateChange(next))
          .catch(() => {});
      }
    };

    checkDue();
    const id = window.setInterval(checkDue, 10_000);
    return () => window.clearInterval(id);
  }, [
    state.reminders,
    state.notifications,
    state.privacyConsent?.allowReminders,
    onStateChange,
  ]);

  const stopBackgroundListening = () => {
    listeningRef.current = false;
    setListening(false);
    if (segmentTimerRef.current) {
      window.clearTimeout(segmentTimerRef.current);
      segmentTimerRef.current = null;
    }
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  };

  useEffect(() => {
    return () => stopBackgroundListening();
  }, []);

  const recordNextSegment = () => {
    const stream = streamRef.current;
    if (!listeningRef.current || !stream) return;

    peakRmsRef.current = 0;
    const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : '';

    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);
    recorderRef.current = recorder;

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = async () => {
      const hadSpeech = peakRmsRef.current > 0.022;
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type: mimeType });

      if (hadSpeech && blob.size > 1200) {
        setProcessing(true);
        setDockError(null);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await samayApi.handsFreeVoice({
            audioBase64,
            mimeType: mimeType.split(';')[0],
            speakReply: !stealthMode,
          });
          onStateChange(res.state);
          if (res.transcript) {
            setLastHeard(res.transcript);
            setLastReply(res.spokenReply);
            if (res.intent === 'open_camera') {
              onTriggerCamera(Boolean(res.autoCapturePhoto));
            } else if (res.intent === 'vibe_code') {
              onNavigate('vibe-code');
            }
            if (res.audioBase64 && res.audioMimeType && !stealthMode) {
              const audio = new Audio(`data:${res.audioMimeType};base64,${res.audioBase64}`);
              await audio.play().catch(() => {});
            }
          }
        } catch (err) {
          setDockError(err instanceof Error ? err.message : 'Background voice check failed.');
        } finally {
          setProcessing(false);
        }
      }

      if (listeningRef.current) {
        recordNextSegment();
      }
    };

    recorder.start();
    segmentTimerRef.current = window.setTimeout(() => {
      if (recorder.state === 'recording') {
        recorder.stop();
      }
    }, 5200);
  };

  const toggleBackgroundListening = async () => {
    if (listening) {
      stopBackgroundListening();
      return;
    }

    setDockError(null);
    if (!state.privacyConsent?.allowBackgroundListening) {
      try {
        const { state: next } = await samayApi.updatePrivacyConsent({
          allowBackgroundListening: true,
        });
        onStateChange(next);
      } catch {
        // continue
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const timeBuf = new Uint8Array(analyser.fftSize);
      const monitorLevel = () => {
        if (!listeningRef.current || !analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(timeBuf);
        let sum = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = (timeBuf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / timeBuf.length);
        if (rms > peakRmsRef.current) peakRmsRef.current = rms;
        meterRafRef.current = requestAnimationFrame(monitorLevel);
      };

      listeningRef.current = true;
      setListening(true);
      meterRafRef.current = requestAnimationFrame(monitorLevel);
      recordNextSegment();
    } catch {
      setDockError('Allow microphone permission for continuous hands-free listening.');
      stopBackgroundListening();
    }
  };

  const toggleStealthMode = async () => {
    const nextVal = !stealthMode;
    try {
      const { state: next } = await samayApi.updatePrivacyConsent({ stealthGameMode: nextVal });
      onStateChange(next);
      if (nextVal) updateDockMode('hidden');
    } catch {
      // ignore
    }
  };

  return (
    <>
      {/* Scheduled AI Urgency Notification Toast */}
      {dueNotif && (
        <div
          className={`fixed ${
            dueAlert ? 'samay-safe-toast-stacked' : 'samay-safe-toast-top'
          } z-50 w-76 max-w-[calc(100vw-1.5rem)] samay-glass rounded-2xl p-3.5 border shadow-2xl space-y-1.5 ${
            dueNotif.urgency === 'critical'
              ? 'border-rose-500/60'
              : dueNotif.urgency === 'high'
              ? 'border-amber-400/60'
              : 'border-sky-400/40 dark:border-emerald-400/40'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-emerald-50">
              <Bell className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="truncate">{dueNotif.title}</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const { state: next } = await samayApi.updateNotification(dueNotif.id, {
                  dismissed: true,
                });
                onStateChange(next);
                setDueNotif(null);
              }}
              aria-label="Dismiss notification"
              className="min-w-[32px] min-h-[32px] -mr-1 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-emerald-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs text-slate-800 dark:text-emerald-50 leading-snug">
            {dueNotif.body}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-emerald-200/70">
            {dueNotif.rationale}
          </p>
        </div>
      )}

      {/* Exact-Time Reminder Alert Toast */}
      {dueAlert && (
        <div className="fixed samay-safe-toast-top z-50 w-72 max-w-[calc(100vw-1.5rem)] samay-glass rounded-2xl p-3.5 border border-amber-400/50 shadow-2xl space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-300 text-xs font-bold">
              <Bell className="w-4 h-4 shrink-0" />
              <span>SAMAY Reminder</span>
            </div>
            <button
              type="button"
              onClick={() => setDueAlert(null)}
              aria-label="Dismiss reminder alert"
              className="min-w-[32px] min-h-[32px] -mr-1 -mt-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-emerald-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-xs font-semibold text-slate-900 dark:text-emerald-50">
            {dueAlert.title}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={async () => {
                const { state: next } = await samayApi.updateReminder(dueAlert.id, {
                  completed: true,
                });
                onStateChange(next);
                setDueAlert(null);
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500 text-emerald-950 text-xs font-semibold cursor-pointer"
            >
              Mark Done
            </button>
          </div>
        </div>
      )}

      {/* Side-Edge Hideable SAMAY Companion System (Mid-Right Edge — Safe Inset Aware) */}
      <div className="fixed samay-safe-right-edge top-1/2 -translate-y-1/2 z-40 flex items-center">
        {dockMode === 'hidden' && (
          <button
            type="button"
            onClick={() => updateDockMode('icon')}
            title="Show SAMAY Quick Companion"
            aria-label="Unhide SAMAY Quick Companion"
            className={`group flex items-center justify-center w-6 min-h-[52px] rounded-l-xl border border-r-0 backdrop-blur-md transition-all duration-200 hover:w-8 cursor-pointer shadow-sm ${
              listening
                ? 'bg-emerald-500/85 border-emerald-300/60 text-emerald-950'
                : 'bg-white/75 dark:bg-[#071F17]/85 border-slate-200/80 dark:border-emerald-400/25 text-slate-500 dark:text-emerald-300 hover:text-slate-900 dark:hover:text-emerald-50'
            }`}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}

        {dockMode === 'icon' && (
          <div className="flex flex-col items-center gap-1.5 pr-2">
            {/* Compact Icon-Only SAMAY Companion Trigger */}
            <button
              type="button"
              onClick={() => updateDockMode('open')}
              title="Open SAMAY Companion"
              aria-label="Open SAMAY Companion"
              className={`w-11 h-11 rounded-xl flex items-center justify-center border shadow-lg transition-all duration-200 hover:scale-105 cursor-pointer ${
                listening
                  ? 'bg-emerald-500 text-emerald-950 border-emerald-300/70'
                  : 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 border-white/25 dark:border-emerald-300/40'
              }`}
            >
              {processing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : listening ? (
                <Mic className="w-4 h-4" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
            </button>

            {/* Quick Hide Back to Side Edge */}
            <button
              type="button"
              onClick={() => updateDockMode('hidden')}
              title="Hide SAMAY icon to side edge"
              aria-label="Hide SAMAY icon"
              className="w-9 h-8 rounded-lg flex items-center justify-center bg-white/85 dark:bg-[#071F17]/90 border border-slate-200/80 dark:border-emerald-400/20 text-slate-500 dark:text-emerald-300 hover:text-slate-900 dark:hover:text-emerald-50 shadow-sm cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {dockMode === 'open' && (
          <div className="mr-2 w-72 max-w-[calc(100vw-1.5rem)] samay-glass rounded-2xl p-3.5 shadow-2xl border border-slate-200/80 dark:border-emerald-400/20 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-lg bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </span>
                <span className="font-display text-xs font-bold text-slate-900 dark:text-emerald-50">
                  SAMAY Companion
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void toggleStealthMode()}
                  title="Stealth Game Mode"
                  aria-label="Toggle Stealth Game Mode"
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    stealthMode
                      ? 'bg-emerald-500 text-emerald-950'
                      : 'text-slate-500 dark:text-emerald-200/75 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateDockMode('hidden')}
                  title="Hide to side edge"
                  aria-label="Hide companion to side edge"
                  className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
                >
                  <EyeOff className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateDockMode('icon')}
                  title="Close to icon"
                  aria-label="Close companion panel"
                  className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Continuous Background Listening Toggle */}
            <button
              type="button"
              onClick={() => void toggleBackgroundListening()}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                listening
                  ? 'bg-emerald-500 text-emerald-950 shadow-sm'
                  : 'border border-slate-200/80 dark:border-emerald-400/20 bg-white/70 dark:bg-[#051811]/70 text-slate-800 dark:text-emerald-100'
              }`}
            >
              <span className="flex items-center gap-2">
                {processing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : listening ? (
                  <Mic className="w-3.5 h-3.5" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" />
                )}
                <span>
                  {processing
                    ? 'Transcribing...'
                    : listening
                    ? 'Voice Listening: On'
                    : 'Voice Listening: Off'}
                </span>
              </span>
              <span className="text-[10px] font-mono opacity-80">
                {listening ? 'LIVE' : 'TAP'}
              </span>
            </button>

            {dockError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-300 bg-rose-500/10 rounded-lg px-2.5 py-1.5">
                {dockError}
              </p>
            )}

            {(lastHeard || lastReply) && (
              <div className="rounded-xl border border-slate-200/70 dark:border-emerald-400/15 bg-white/60 dark:bg-[#051811]/60 p-2.5 space-y-1 text-[11px] max-h-28 overflow-y-auto">
                {lastHeard && (
                  <p className="text-slate-500 dark:text-emerald-200/70">
                    <span className="font-semibold">You:</span> {lastHeard}
                  </p>
                )}
                {lastReply && (
                  <p className="text-slate-900 dark:text-emerald-50 font-medium">
                    <span className="font-semibold">SAMAY:</span> {lastReply}
                  </p>
                )}
              </div>
            )}

            {/* Quick Companion Actions */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onTriggerCamera(true);
                  updateDockMode('icon');
                }}
                className="min-h-[48px] flex flex-col items-center justify-center gap-1 p-2 rounded-xl border border-slate-200/75 dark:border-emerald-400/15 bg-white/65 dark:bg-[#051811]/65 text-[10px] font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Photo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('companion');
                  updateDockMode('icon');
                }}
                className="min-h-[48px] flex flex-col items-center justify-center gap-1 p-2 rounded-xl border border-slate-200/75 dark:border-emerald-400/15 bg-white/65 dark:bg-[#051811]/65 text-[10px] font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Inbox className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Sandbox</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('live-voice');
                  updateDockMode('icon');
                }}
                className="min-h-[48px] flex flex-col items-center justify-center gap-1 p-2 rounded-xl border border-slate-200/75 dark:border-emerald-400/15 bg-white/65 dark:bg-[#051811]/65 text-[10px] font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Voice</span>
              </button>
            </div>

            {onOpenVoiceGuide && (
              <button
                type="button"
                onClick={() => {
                  updateDockMode('icon');
                  onOpenVoiceGuide();
                }}
                className="w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200/75 dark:border-emerald-400/20 bg-white/60 dark:bg-[#051811]/60 text-xs font-medium text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Voice Commands Cheat Sheet</span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
