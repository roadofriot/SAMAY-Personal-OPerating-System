import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Gamepad2,
  Inbox,
  Link2,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  Zap,
} from 'lucide-react';
import type { PrivacyConsentSettings, SamayState, UrgencyLevel } from '../../shared/types';
import { samayApi } from '../lib/api';

const URGENCY_BADGE: Record<UrgencyLevel, string> = {
  critical: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30',
  high: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30',
  medium: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30',
  low: 'bg-slate-500/15 text-slate-600 dark:text-emerald-200/70 border border-slate-400/25',
};

interface CompanionSandboxViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  autoOpenCamera?: boolean;
  autoCapturePhoto?: boolean;
  onConsumeCameraTrigger?: () => void;
}

export function CompanionSandboxView({
  state,
  onStateChange,
  autoOpenCamera = false,
  autoCapturePhoto = false,
  onConsumeCameraTrigger,
}: CompanionSandboxViewProps) {
  // Reminder form state
  const [remTitle, setRemTitle] = useState('');
  const [remDue, setRemDue] = useState(() => {
    const d = new Date(Date.now() + 15 * 60 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [remRepeat, setRemRepeat] = useState<'none' | 'daily' | 'weekly'>('none');
  const [savingRem, setSavingRem] = useState(false);

  // Private Sandbox Inbox form state
  const [msgChannel, setMsgChannel] = useState<'email' | 'message'>('email');
  const [msgSender, setMsgSender] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [addingMsg, setAddingMsg] = useState(false);
  const [inboxSummary, setInboxSummary] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [speakingSummary, setSpeakingSummary] = useState(false);

  // Live Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [capturePrompt, setCapturePrompt] = useState('');
  const [lastPhotoUrl, setLastPhotoUrl] = useState<string | null>(null);
  const [lastPhotoAnalysis, setLastPhotoAnalysis] = useState<string | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Background API Polling form state
  const [pollName, setPollName] = useState('');
  const [pollChannel, setPollChannel] = useState<'email' | 'message'>('email');
  const [pollUrl, setPollUrl] = useState('');
  const [pollInterval, setPollInterval] = useState(60);
  const [pollAuthHeader, setPollAuthHeader] = useState('Authorization');
  const [pollAuthToken, setPollAuthToken] = useState('');
  const [pollAuthEnvVar, setPollAuthEnvVar] = useState('');
  const [addingPoll, setAddingPoll] = useState(false);
  const [pollingNow, setPollingNow] = useState(false);
  const [analyzingMsgId, setAnalyzingMsgId] = useState<string | null>(null);

  const consent = state.privacyConsent;

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async (): Promise<boolean> => {
    if (!consent.allowCamera) {
      setErrorMsg('Enable "Camera Consent" in Privacy Sandbox Controls first.');
      return false;
    }
    setErrorMsg(null);
    try {
      stopCamera();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
      return true;
    } catch {
      setErrorMsg('Camera permission was denied or no camera was detected on this device.');
      return false;
    }
  };

  const capturePhotoNow = async () => {
    const video = videoRef.current;
    if (!video || !streamRef.current) {
      setErrorMsg('Start the camera preview first to take a photo.');
      return;
    }
    setCapturing(true);
    setErrorMsg(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 960;
      canvas.height = video.videoHeight || 540;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to capture frame.');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const imageDataUrl = canvas.toDataURL('image/jpeg', 0.85);
      setLastPhotoUrl(imageDataUrl);

      const { node, analysis, state: next } = await samayApi.captureCameraPhoto({
        imageDataUrl,
        prompt: capturePrompt.trim() || undefined,
      });
      onStateChange(next);
      setLastPhotoAnalysis(analysis);
      setStatusMsg(`Saved ${node.name} privately inside Workspace Files/media/.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Photo capture failed.');
    } finally {
      setCapturing(false);
    }
  };

  // Support hands-free voice command ("open camera" / "take photo")
  useEffect(() => {
    if (!autoOpenCamera) return;
    let timer: number | undefined;
    void (async () => {
      const opened = await startCamera();
      if (opened && autoCapturePhoto) {
        timer = window.setTimeout(() => {
          void capturePhotoNow();
        }, 1200);
      }
      onConsumeCameraTrigger?.();
    })();
    return () => {
      if (timer) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenCamera, autoCapturePhoto]);

  const toggleConsent = async (key: keyof PrivacyConsentSettings) => {
    const nextVal = !consent[key];
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.updatePrivacyConsent({ [key]: nextVal });
      onStateChange(next);
      if (key === 'allowCamera' && !nextVal) stopCamera();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update privacy setting.');
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remTitle.trim() || !remDue) return;
    setSavingRem(true);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.createReminder({
        title: remTitle.trim(),
        dueAt: new Date(remDue).toISOString(),
        repeat: remRepeat,
        source: 'manual',
      });
      onStateChange(next);
      setRemTitle('');
      setStatusMsg('Reminder scheduled. SAMAY will chime right on time.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create reminder.');
    } finally {
      setSavingRem(false);
    }
  };

  const handleToggleReminderDone = async (id: string, completed: boolean) => {
    try {
      const { state: next } = await samayApi.updateReminder(id, { completed: !completed });
      onStateChange(next);
    } catch {
      // ignore
    }
  };

  const handleDeleteReminder = async (id: string) => {
    try {
      const { state: next } = await samayApi.deleteReminder(id);
      onStateChange(next);
    } catch {
      // ignore
    }
  };

  const handleAddSandboxMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgSender.trim() || !msgBody.trim()) return;
    setAddingMsg(true);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.addSandboxMessage({
        channel: msgChannel,
        sender: msgSender.trim(),
        subject: msgSubject.trim() || 'Direct Message',
        body: msgBody.trim(),
      });
      onStateChange(next);
      setMsgSender('');
      setMsgSubject('');
      setMsgBody('');
      setStatusMsg('Stored privately inside your local SAMAY sandbox.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save message.');
    } finally {
      setAddingMsg(false);
    }
  };

  const handleSummarizeInbox = async (speakAfter = false) => {
    setSummarizing(true);
    setErrorMsg(null);
    try {
      const { summary, state: next } = await samayApi.summarizeSandboxInbox();
      onStateChange(next);
      setInboxSummary(summary);
      if (speakAfter && summary) {
        setSpeakingSummary(true);
        try {
          const tts = await samayApi.synthesizeSpeech(
            summary,
            state.settings.voiceName || 'Zephyr',
            state.settings.defaultMood || 'adaptive'
          );
          const audio = new Audio(`data:${tts.mimeType};base64,${tts.audioBase64}`);
          audio.onended = () => setSpeakingSummary(false);
          audio.onerror = () => setSpeakingSummary(false);
          await audio.play();
        } catch {
          setSpeakingSummary(false);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Inbox summary failed.');
    } finally {
      setSummarizing(false);
    }
  };

  const consentItems: Array<{
    key: keyof PrivacyConsentSettings;
    label: string;
    desc: string;
  }> = [
    {
      key: 'sandboxLocked',
      label: 'Local Privacy Sandbox Lock',
      desc: 'Keep all personal messages, photos & logs strictly inside your private workspace.',
    },
    {
      key: 'allowBackgroundListening',
      label: 'Continuous Background Voice',
      desc: 'Allow the floating mini-popup to listen hands-free (toggle off anytime).',
    },
    {
      key: 'allowCamera',
      label: 'Camera & Vision Consent',
      desc: 'Allow SAMAY to open device camera and save/analyze photos on request.',
    },
    {
      key: 'allowReminders',
      label: 'Exact-Time Reminders',
      desc: 'Allow voice or manual reminders with live chime notifications.',
    },
    {
      key: 'allowInboxAnalysis',
      label: 'Private Inbox Reader',
      desc: 'Allow SAMAY to read & summarize emails/messages you place in the sandbox.',
    },
    {
      key: 'stealthGameMode',
      label: 'Game Mode Overlay',
      desc: 'Hide all UI chrome into a draggable 50px semi-transparent orb. Double-tap to restore.',
    },
  ];

  const handleAddPollSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pollName.trim() || !pollUrl.trim()) return;
    setAddingPoll(true);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.addPollSource({
        name: pollName.trim(),
        channel: pollChannel,
        endpointUrl: pollUrl.trim(),
        intervalSeconds: pollInterval,
        authHeaderName: pollAuthHeader.trim() || 'Authorization',
        authToken: pollAuthToken.trim() || undefined,
        authEnvVar: pollAuthEnvVar.trim() || undefined,
      });
      onStateChange(next);
      setPollName('');
      setPollUrl('');
      setPollAuthToken('');
      setPollAuthEnvVar('');
      setStatusMsg('Added API polling source. Background poller will check and analyze urgency automatically.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add API source.');
    } finally {
      setAddingPoll(false);
    }
  };

  const handleRunPollNow = async (sourceId?: string) => {
    setPollingNow(true);
    setErrorMsg(null);
    try {
      const res = await samayApi.runPollNow(sourceId);
      onStateChange(res.state);
      if (res.errors.length > 0) {
        setErrorMsg(res.errors.join(' · '));
      } else {
        setStatusMsg(
          `Poll complete: ${res.importedCount} new message(s) analyzed, ${res.scheduledCount} SAMAY notification(s) scheduled.`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Background poll failed.');
    } finally {
      setPollingNow(false);
    }
  };

  const handleReanalyzeMsg = async (id: string) => {
    setAnalyzingMsgId(id);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.analyzeSandboxMessage(id);
      onStateChange(next);
      setStatusMsg('Analyzed urgency and scheduled a SAMAY notification.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Urgency analysis failed.');
    } finally {
      setAnalyzingMsgId(null);
    }
  };

  return (
    <div className="min-h-full p-2 sm:p-4 max-w-7xl mx-auto space-y-4">
      {/* Header Banner */}
      <div className="samay-glass rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-2xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-emerald-50">
                Personal Companion Sandbox
              </h1>
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                <Lock className="w-3 h-3" />
                <span>Zero External Leak</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-200/70">
              Consent-gated reminders, private local inbox reader, live camera vision & stealth game mode.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void toggleConsent('stealthGameMode')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition-all ${
            consent.stealthGameMode
              ? 'bg-emerald-500 text-emerald-950 shadow-md'
              : 'samay-card text-slate-700 dark:text-emerald-100'
          }`}
        >
          <Gamepad2 className="w-3.5 h-3.5" />
          <span>{consent.stealthGameMode ? 'Stealth Game Mode: ON' : 'Stealth Game Mode: OFF'}</span>
        </button>
      </div>

      {(statusMsg || errorMsg) && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs font-medium border ${
            errorMsg
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      {/* Privacy Consent Controls Grid */}
      <section className="samay-glass rounded-3xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
            Privacy Consent & Sandbox Permissions
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-emerald-200/65">
            Every capability requires your explicit opt-in
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {consentItems.map((item) => {
            const on = consent[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => void toggleConsent(item.key)}
                className={`p-3 rounded-2xl text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                  on
                    ? 'bg-emerald-500/10 border border-emerald-500/30 dark:bg-emerald-500/15'
                    : 'samay-card opacity-85'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50">
                    {item.label}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-emerald-200/70 leading-snug">
                    {item.desc}
                  </p>
                </div>
                <span
                  className={`shrink-0 mt-0.5 w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                    on ? 'bg-emerald-500 justify-end' : 'bg-slate-300 dark:bg-slate-700 justify-start'
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Exact-Time Reminders */}
        <section className="lg:col-span-5 samay-glass rounded-3xl p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Exact-Time Reminders
              </h2>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-emerald-300/70">
              {state.reminders.filter((r) => !r.completed).length} active
            </span>
          </div>

          <form onSubmit={handleAddReminder} className="space-y-2 p-3 rounded-2xl samay-card">
            <input
              value={remTitle}
              onChange={(e) => setRemTitle(e.target.value)}
              placeholder='e.g. "Call client" or "Drink water"'
              className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="datetime-local"
                value={remDue}
                onChange={(e) => setRemDue(e.target.value)}
                className="rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
              <select
                value={remRepeat}
                onChange={(e) => setRemRepeat(e.target.value as 'none' | 'daily' | 'weekly')}
                className="rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              >
                <option value="none">Once</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={savingRem || !remTitle.trim()}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{savingRem ? 'Scheduling...' : 'Add Reminder'}</span>
            </button>
          </form>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {state.reminders.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-emerald-200/65 text-center py-4">
                No reminders yet. Add one above or say "Remind me in 10 minutes..." in Voice mode.
              </p>
            ) : (
              state.reminders.map((rem) => {
                const dueDate = new Date(rem.dueAt);
                const isOverdue = !rem.completed && dueDate.getTime() <= Date.now();
                return (
                  <div
                    key={rem.id}
                    className={`p-3 rounded-2xl samay-card flex items-start justify-between gap-2 ${
                      rem.completed ? 'opacity-55' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleReminderDone(rem.id, rem.completed)}
                      className="flex items-start gap-2.5 text-left min-w-0 cursor-pointer"
                    >
                      <CheckCircle2
                        className={`w-4 h-4 mt-0.5 shrink-0 ${
                          rem.completed
                            ? 'text-emerald-500'
                            : 'text-slate-400 dark:text-emerald-300/40'
                        }`}
                      />
                      <div className="min-w-0">
                        <div
                          className={`text-xs font-semibold ${
                            rem.completed
                              ? 'line-through text-slate-500'
                              : 'text-slate-900 dark:text-emerald-50'
                          }`}
                        >
                          {rem.title}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span className={isOverdue ? 'text-amber-600 dark:text-amber-300 font-semibold' : ''}>
                            {dueDate.toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                          {rem.source === 'voice' && (
                            <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-700 dark:text-emerald-300 text-[10px]">
                              Voice
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteReminder(rem.id)}
                      aria-label="Delete reminder"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Live Camera Capture + Vision Analysis */}
        <section className="lg:col-span-7 samay-glass rounded-3xl p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Live Camera & Private Vision Capture
              </h2>
            </div>

            <div className="flex items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                  <span>Open Camera</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={capturing}
                    onClick={() => void capturePhotoNow()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 text-emerald-950 cursor-pointer disabled:opacity-50"
                  >
                    {capturing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    <span>{capturing ? 'Analyzing...' : 'Take Photo'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl samay-card text-xs text-slate-600 dark:text-emerald-200 cursor-pointer"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    <span>Close</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <input
            value={capturePrompt}
            onChange={(e) => setCapturePrompt(e.target.value)}
            placeholder="Optional vision instruction (e.g. 'Read the notes on this page' or 'Identify this item')"
            className="w-full rounded-xl px-3 py-2 text-xs bg-white/80 dark:bg-[#051811]/80 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl overflow-hidden bg-slate-950 aspect-video flex items-center justify-center relative border border-slate-800">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              {!cameraActive && (
                <div className="text-center p-4 space-y-1.5 text-slate-400">
                  <Camera className="w-7 h-7 mx-auto opacity-60" />
                  <p className="text-xs">Camera idle · Say "Take a photo" or tap Open Camera</p>
                </div>
              )}
            </div>

            <div className="rounded-2xl samay-card p-3 flex flex-col justify-between gap-2">
              {lastPhotoUrl ? (
                <>
                  <img
                    src={lastPhotoUrl}
                    alt="Last captured camera photo"
                    className="w-full h-32 object-cover rounded-xl"
                  />
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold text-sky-700 dark:text-emerald-300 flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      <span>Gemini Vision Analysis</span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-emerald-100/85 leading-relaxed">
                      {lastPhotoAnalysis || 'Saved to Workspace Files/media/.'}
                    </p>
                  </div>
                </>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 text-xs text-slate-500 dark:text-emerald-200/65">
                  Captured photos are saved privately inside <span className="font-mono">Files/media/</span> and analyzed immediately.
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Private Sandboxed Inbox (Emails & Messages) */}
      <section className="samay-glass rounded-3xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Inbox className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
              Private Sandboxed Inbox (Emails & Messages)
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={summarizing}
              onClick={() => void handleSummarizeInbox(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl samay-card text-xs font-semibold text-slate-700 dark:text-emerald-100 cursor-pointer disabled:opacity-50"
            >
              {summarizing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>AI Summary</span>
            </button>
            <button
              type="button"
              disabled={summarizing || speakingSummary}
              onClick={() => void handleSummarizeInbox(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer disabled:opacity-50"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{speakingSummary ? 'Reading Aloud...' : 'Read Aloud'}</span>
            </button>
          </div>
        </div>

        {inboxSummary && (
          <div className="rounded-2xl p-3.5 bg-sky-500/10 dark:bg-emerald-500/15 border border-sky-400/30 dark:border-emerald-400/30 text-xs text-slate-800 dark:text-emerald-50 leading-relaxed">
            <span className="font-bold mr-1.5">SAMAY Digest:</span>
            {inboxSummary}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleAddSandboxMsg} className="lg:col-span-5 p-3.5 rounded-2xl samay-card space-y-2.5">
            <div className="text-xs font-bold text-slate-900 dark:text-emerald-50">
              Add Email / Message to Local Sandbox
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setMsgChannel('email')}
                className={`flex-1 py-1.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                  msgChannel === 'email'
                    ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                    : 'bg-slate-900/5 dark:bg-emerald-400/10 text-slate-600 dark:text-emerald-200'
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email</span>
              </button>
              <button
                type="button"
                onClick={() => setMsgChannel('message')}
                className={`flex-1 py-1.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                  msgChannel === 'message'
                    ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                    : 'bg-slate-900/5 dark:bg-emerald-400/10 text-slate-600 dark:text-emerald-200'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Message</span>
              </button>
            </div>
            <input
              value={msgSender}
              onChange={(e) => setMsgSender(e.target.value)}
              placeholder="Sender (e.g. alex@company.com or Mom)"
              className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
            />
            <input
              value={msgSubject}
              onChange={(e) => setMsgSubject(e.target.value)}
              placeholder="Subject / Topic"
              className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
            />
            <textarea
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              rows={3}
              placeholder="Paste email or message content for private local AI analysis..."
              className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none resize-none"
            />
            <button
              type="submit"
              disabled={addingMsg || !msgSender.trim() || !msgBody.trim()}
              className="w-full py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-45 cursor-pointer"
            >
              {addingMsg ? 'Saving...' : 'Store in Private Sandbox'}
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2 max-h-72 overflow-y-auto pr-1">
            {state.sandboxInbox.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-emerald-200/65 text-center py-8">
                No private inbox messages yet. Paste an email or message on the left or connect a background API feed below.
              </p>
            ) : (
              state.sandboxInbox.map((msg) => (
                <div
                  key={msg.id}
                  className="p-3 rounded-2xl samay-card flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-900/10 dark:bg-emerald-400/15 text-slate-700 dark:text-emerald-200">
                        {msg.channel}
                      </span>
                      {msg.urgency && (
                        <span
                          className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                            URGENCY_BADGE[msg.urgency]
                          }`}
                        >
                          {msg.urgency}
                          {typeof msg.urgencyScore === 'number' ? ` · ${msg.urgencyScore}` : ''}
                        </span>
                      )}
                      <span className="text-xs font-bold text-slate-900 dark:text-emerald-50 truncate">
                        {msg.subject}
                      </span>
                      {!msg.read && (
                        <span className="w-2 h-2 rounded-full bg-sky-500 dark:bg-emerald-400 shrink-0" />
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                      From: {msg.sender}
                      {msg.sourceName ? ` · via ${msg.sourceName}` : ''}
                    </div>
                    <p className="text-xs text-slate-700 dark:text-emerald-100/85 leading-relaxed">
                      {msg.body}
                    </p>
                    {msg.urgencyReason && (
                      <p className="text-[11px] text-sky-700 dark:text-emerald-300/85">
                        AI Triage: {msg.urgencyReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={analyzingMsgId === msg.id}
                      onClick={() => void handleReanalyzeMsg(msg.id)}
                      title="Analyze urgency & schedule SAMAY notification"
                      aria-label="Analyze message urgency"
                      className="p-1 text-slate-400 hover:text-amber-500 cursor-pointer disabled:opacity-40"
                    >
                      {analyzingMsgId === msg.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const { state: next } = await samayApi.deleteSandboxMessage(msg.id);
                        onStateChange(next);
                      }}
                      aria-label="Delete sandbox message"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Background Email & Message API Polling Service + Scheduled SAMAY Notifications */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 samay-glass rounded-3xl p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Background API Poller (Emails & Messages)
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const { state: next } = await samayApi.togglePolling(!state.pollingEnabled);
                  onStateChange(next);
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold cursor-pointer transition-colors ${
                  state.pollingEnabled
                    ? 'bg-emerald-500 text-emerald-950'
                    : 'samay-card text-slate-600 dark:text-emerald-200'
                }`}
              >
                {state.pollingEnabled ? 'Poller: ACTIVE' : 'Poller: PAUSED'}
              </button>

              <button
                type="button"
                disabled={pollingNow || (state.pollSources?.length ?? 0) === 0}
                onClick={() => void handleRunPollNow()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[11px] font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${pollingNow ? 'animate-spin' : ''}`} />
                <span>Poll Now</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleAddPollSource} className="p-3.5 rounded-2xl samay-card space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-emerald-50">
                Connect User-Provided HTTPS API
              </span>
              <span className="text-[10px] text-slate-500 dark:text-emerald-200/65">
                JSON array or {'{ messages / emails / items }'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={pollName}
                onChange={(e) => setPollName(e.target.value)}
                placeholder="Feed Name (e.g. Work Mail API)"
                className="sm:col-span-2 rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
              <select
                value={pollChannel}
                onChange={(e) => setPollChannel(e.target.value as 'email' | 'message')}
                className="rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              >
                <option value="email">Email API</option>
                <option value="message">Message API</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                value={pollUrl}
                onChange={(e) => setPollUrl(e.target.value)}
                placeholder="https://api.example.com/v1/inbox"
                className="sm:col-span-3 rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
              <select
                value={pollInterval}
                onChange={(e) => setPollInterval(Number(e.target.value))}
                aria-label="Polling interval"
                className="rounded-xl px-2.5 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              >
                <option value={30}>Every 30s</option>
                <option value={60}>Every 60s</option>
                <option value={300}>Every 5m</option>
                <option value={900}>Every 15m</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                value={pollAuthHeader}
                onChange={(e) => setPollAuthHeader(e.target.value)}
                placeholder="Auth Header (Authorization)"
                className="rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
              <input
                type="password"
                value={pollAuthToken}
                onChange={(e) => setPollAuthToken(e.target.value)}
                placeholder="Session Token (RAM-only, optional)"
                className="rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
              <input
                value={pollAuthEnvVar}
                onChange={(e) => setPollAuthEnvVar(e.target.value)}
                placeholder="Or Server Secret Env Var"
                className="rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] text-slate-500 dark:text-emerald-200/65">
                Public HTTPS only · Private IPs blocked · Tokens stay server-side in RAM
              </span>
              <button
                type="submit"
                disabled={addingPoll || !pollName.trim() || !pollUrl.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-45 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>{addingPoll ? 'Adding...' : 'Add API Source'}</span>
              </button>
            </div>
          </form>

          <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
            {(state.pollSources?.length ?? 0) === 0 ? (
              <p className="text-xs text-slate-500 dark:text-emerald-200/65 text-center py-4">
                No external polling endpoints configured yet. Add any HTTPS JSON email/message API above.
              </p>
            ) : (
              state.pollSources.map((src) => (
                <div
                  key={src.id}
                  className="p-3 rounded-2xl samay-card flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-emerald-50 truncate">
                        {src.name}
                      </span>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-900/10 dark:bg-emerald-400/15 text-slate-700 dark:text-emerald-200">
                        {src.channel} · {src.intervalSeconds}s
                      </span>
                      {src.lastStatus === 'ok' && (
                        <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-300">
                          OK ({src.itemsImportedCount} imported)
                        </span>
                      )}
                      {src.lastStatus === 'error' && (
                        <span className="text-[10px] font-mono text-rose-500">ERROR</span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/65 truncate">
                      {src.endpointUrl}
                    </div>
                    {src.lastError && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-300">{src.lastError}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={pollingNow}
                      onClick={() => void handleRunPollNow(src.id)}
                      title="Poll this API now"
                      className="p-1.5 rounded-lg samay-card text-slate-600 dark:text-emerald-200 hover:text-sky-600 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const { state: next } = await samayApi.updatePollSource(src.id, {
                          enabled: !src.enabled,
                        });
                        onStateChange(next);
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                        src.enabled
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {src.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const { state: next } = await samayApi.deletePollSource(src.id);
                        onStateChange(next);
                      }}
                      aria-label="Delete API source"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Scheduled SAMAY Notifications Queue */}
        <div className="lg:col-span-5 samay-glass rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Scheduled SAMAY Alerts
              </h2>
            </div>
            <span className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/70">
              {(state.notifications ?? []).filter((n) => !n.dismissed).length} queued
            </span>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
            {(state.notifications?.length ?? 0) === 0 ? (
              <p className="text-xs text-slate-500 dark:text-emerald-200/65 text-center py-8">
                Incoming emails and messages analyzed for urgency automatically schedule SAMAY alerts here.
              </p>
            ) : (
              state.notifications.map((notif) => (
                <div
                  key={notif.id}
                  className={`p-3 rounded-2xl samay-card space-y-1.5 ${
                    notif.dismissed ? 'opacity-50' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      <span
                        className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                          URGENCY_BADGE[notif.urgency]
                        }`}
                      >
                        {notif.urgency}
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-emerald-50 truncate">
                        {notif.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const { state: next } = await samayApi.deleteNotification(notif.id);
                        onStateChange(next);
                      }}
                      aria-label="Delete notification"
                      className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-emerald-100/90 leading-snug">
                    {notif.body}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-emerald-200/65">
                    <span className="truncate">{notif.rationale}</span>
                    <span className="font-mono shrink-0">
                      {notif.delivered
                        ? 'Delivered'
                        : new Date(notif.scheduledFor).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
