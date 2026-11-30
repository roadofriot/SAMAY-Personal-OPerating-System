import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Gamepad2,
  Inbox,
  Loader2,
  Mic,
  MicOff,
  Minimize2,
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

interface FloatingCompanionDockProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onNavigate: (section: NavSection) => void;
  onTriggerCamera: (autoCapture: boolean) => void;
}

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
}: FloatingCompanionDockProps) {
  const [expanded, setExpanded] = useState(false);
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [lastHeard, setLastHeard] = useState('');
  const [lastReply, setLastReply] = useState('');
  const [dockError, setDockError] = useState<string | null>(null);
  const [dueAlert, setDueAlert] = useState<ReminderItem | null>(null);
  const [dueNotif, setDueNotif] = useState<ScheduledNotification | null>(null);

  const lastTapRef = useRef<number>(0);
  const listeningRef = useRef<boolean>(false);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const peakRmsRef = useRef<number>(0);
  const meterRafRef = useRef<number | null>(null);
  const segmentTimerRef = useRef<number | null>(null);

  const stealthMode = state.privacyConsent?.stealthGameMode ?? false;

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

  // Exact-time Reminder & Scheduled AI Urgency Notification Watcher (checks every 10 seconds)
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
      if (nextVal) setExpanded(false);
    } catch {
      // ignore
    }
  };

  // Double-tap / double-click handler for Stealth Game Mode wake-up
  const handleStealthTap = () => {
    const now = Date.now();
    if (now - lastTapRef.current < 360) {
      setExpanded(true);
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <>
      {/* Scheduled AI Urgency Notification Toast */}
      {dueNotif && (
        <div
          className={`fixed ${
            dueAlert ? 'top-44' : 'top-16'
          } right-3 z-50 w-76 samay-glass rounded-2xl p-3.5 border shadow-2xl space-y-1.5 ${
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
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-emerald-100 cursor-pointer"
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
        <div className="fixed top-16 right-3 z-50 w-72 samay-glass rounded-2xl p-3.5 border border-amber-400/50 shadow-2xl space-y-2 animate-in fade-in">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-300 text-xs font-bold">
              <Bell className="w-4 h-4 shrink-0 animate-bounce" />
              <span>SAMAY Reminder</span>
            </div>
            <button
              type="button"
              onClick={() => setDueAlert(null)}
              aria-label="Dismiss reminder alert"
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-emerald-100 cursor-pointer"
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
              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-emerald-950 text-[11px] font-semibold cursor-pointer"
            >
              Mark Done
            </button>
          </div>
        </div>
      )}

      {/* Floating Mini-Popup / Stealth Edge Dot */}
      <div className="fixed bottom-3 right-3 z-40">
        {!expanded ? (
          stealthMode ? (
            /* Ultra-minimal Stealth / Game Mode edge dot — double-tap to wake */
            <button
              type="button"
              onClick={handleStealthTap}
              onDoubleClick={() => setExpanded(true)}
              title="SAMAY Stealth Mode — Double-tap or double-click to open mini-popup"
              aria-label="SAMAY Stealth Mode — Double-tap to wake"
              className={`w-6 h-6 rounded-full flex items-center justify-center transition-opacity cursor-pointer shadow-md border ${
                listening
                  ? 'bg-emerald-500/80 border-emerald-200/80 opacity-65 hover:opacity-100 animate-pulse'
                  : 'bg-[#0E3A5D]/70 dark:bg-emerald-500/50 border-white/40 opacity-35 hover:opacity-85'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-white" />
            </button>
          ) : (
            /* Compact Normal Minimized Pill */
            <div className="flex items-center gap-1.5 p-1 rounded-full samay-glass shadow-xl border border-white/60 dark:border-emerald-400/25">
              <button
                type="button"
                onClick={() => void toggleBackgroundListening()}
                title={listening ? 'Stop background listening' : 'Start background listening'}
                aria-label={listening ? 'Stop background listening' : 'Start background listening'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                  listening
                    ? 'bg-emerald-500 text-emerald-950 shadow-md animate-pulse'
                    : 'bg-[#0E3A5D] text-white dark:bg-emerald-500/20 dark:text-emerald-200'
                }`}
              >
                {processing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : listening ? (
                  <Mic className="w-3.5 h-3.5" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="pr-2.5 pl-1 py-1 text-[11px] font-semibold text-slate-800 dark:text-emerald-100 flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-sky-600 dark:text-emerald-400" />
                <span>{listening ? 'Listening' : 'SAMAY'}</span>
              </button>
            </div>
          )
        ) : (
          /* Compact Expanded Background Mini-Popup */
          <div className="w-72 sm:w-80 samay-glass rounded-3xl p-3.5 shadow-2xl border border-white/70 dark:border-emerald-400/25 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    listening ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400 dark:bg-emerald-600'
                  }`}
                />
                <span className="font-display text-xs font-bold text-slate-900 dark:text-emerald-50">
                  SAMAY Background Mini
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void toggleStealthMode()}
                  title="Stealth Game Mode (double-tap edge dot to wake)"
                  className={`p-1.5 rounded-lg text-xs cursor-pointer ${
                    stealthMode
                      ? 'bg-emerald-500 text-emerald-950'
                      : 'text-slate-500 dark:text-emerald-200/75 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
                  }`}
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Minimize popup"
                  className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Continuous Background Listening Switch */}
            <button
              type="button"
              onClick={() => void toggleBackgroundListening()}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                listening
                  ? 'bg-emerald-500 text-emerald-950 shadow-md'
                  : 'samay-card text-slate-800 dark:text-emerald-100'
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
                    ? 'Transcribing speech...'
                    : listening
                    ? 'Background Listening: ON'
                    : 'Background Listening: OFF'}
                </span>
              </span>
              <span className="text-[10px] font-mono opacity-80">
                {listening ? 'LIVE' : 'TAP'}
              </span>
            </button>

            {dockError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-300 bg-rose-500/10 rounded-xl px-2.5 py-1.5">
                {dockError}
              </p>
            )}

            {(lastHeard || lastReply) && (
              <div className="rounded-2xl samay-card p-2.5 space-y-1 text-[11px] max-h-28 overflow-y-auto">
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

            {/* Compact Quick Personal Companion Actions */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onTriggerCamera(true);
                  setExpanded(false);
                }}
                className="flex flex-col items-center gap-1 p-2 rounded-xl samay-card text-[10px] font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
                <span>Snap Photo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('companion');
                  setExpanded(false);
                }}
                className="flex flex-col items-center gap-1 p-2 rounded-xl samay-card text-[10px] font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Inbox className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
                <span>Sandbox</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('live-voice');
                  setExpanded(false);
                }}
                className="flex flex-col items-center gap-1 p-2 rounded-xl samay-card text-[10px] font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
                <span>Full Voice</span>
              </button>
            </div>

            {stealthMode && (
              <p className="text-[10px] text-center text-slate-500 dark:text-emerald-200/65">
                Stealth Mode active · Minimize hides into a tiny corner dot (double-tap to wake).
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
