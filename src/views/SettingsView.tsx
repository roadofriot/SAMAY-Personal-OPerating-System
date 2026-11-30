import { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cloud,
  Cpu,
  Gauge,
  HardDrive,
  Loader2,
  RefreshCw,
  Smartphone,
  Trash2,
  Volume2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type { MoodMode, SamaySettings, SamayState, VoiceName } from '../../shared/types';
import { samayApi } from '../lib/api';
import { useOfflineSyncStatus } from '../lib/offlineSync';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface SettingsViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const VOICES: Array<{ id: VoiceName; note: string }> = [
  { id: 'Kore', note: 'Clear, balanced, calm conversational' },
  { id: 'Puck', note: 'Warm, upbeat, natural collaborator' },
  { id: 'Charon', note: 'Grounded, steady, analytical' },
  { id: 'Fenrir', note: 'Crisp, direct, executive cadence' },
  { id: 'Zephyr', note: 'Soft, relaxed, low-stimulation' },
];

export function SettingsView({ state, onStateChange }: SettingsViewProps) {
  const [draft, setDraft] = useState<SamaySettings>(state.settings);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const sync = useOfflineSyncStatus();

  const metrics = state.usageMetrics ?? {
    totalRequests: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalTokens: 0,
    cloudRequests: 0,
    localRequests: 0,
    offlineQueueSyncedCount: 0,
    byModel: {},
    byCategory: {},
    recentEvents: [],
  };

  const modelRows = useMemo(
    () => Object.values(metrics.byModel).sort((a, b) => b.totalTokens - a.totalTokens),
    [metrics.byModel]
  );

  const categoryRows = useMemo(
    () =>
      Object.entries(metrics.byCategory)
        .map(([name, val]) => ({ name, ...val }))
        .sort((a, b) => b.totalTokens - a.totalTokens),
    [metrics.byCategory]
  );

  const maxModelTokens = Math.max(1, ...modelRows.map((m) => m.totalTokens));
  const maxCatTokens = Math.max(1, ...categoryRows.map((c) => c.totalTokens));
  const avgLatencyMs = useMemo(() => {
    if (modelRows.length === 0) return 0;
    const weighted = modelRows.reduce((acc, m) => acc + m.avgLatencyMs * m.requests, 0);
    const totalReq = modelRows.reduce((acc, m) => acc + m.requests, 0);
    return totalReq > 0 ? Math.round(weighted / totalReq) : 0;
  }, [modelRows]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedToast(false);
    try {
      const { state: next } = await samayApi.updateSettings(draft);
      onStateChange(next);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleTestVoice = async () => {
    setTestingVoice(true);
    setVoiceError(null);
    try {
      const { audioBase64, mimeType } = await samayApi.synthesizeSpeech(
        `Hello ${draft.userProfile.name}. SAMAY voice pipeline is ready using the ${draft.voiceName} persona in ${draft.defaultMood} mode.`,
        draft.voiceName,
        draft.defaultMood
      );
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      await audio.play();
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Unable to preview voice.');
    } finally {
      setTestingVoice(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-emerald-50">
            Settings, AI Telemetry & Offline Sync
          </h1>
          <p className="text-sm text-slate-500 dark:text-emerald-200/70">
            Monitor cloud & local model efficiency, token throughput, PWA offline readiness, and brain routing policies.
          </p>
        </div>
        <PWAInstallButton />
      </div>

      {/* Visual AI Model Usage, Tokens & Connectivity Dashboard */}
      <section className="samay-glass rounded-3xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center">
              <Activity className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                AI Usage, Tokens & Connectivity Dashboard
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Real-time telemetry across Cloud Gemini, Local Fallback Triage, and Offline Background Sync
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                sync.isOnline
                  ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/15 border-amber-500/30 text-amber-800 dark:text-amber-300'
              }`}
            >
              {sync.isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{sync.isOnline ? 'Online · Connected' : 'Offline Mode Active'}</span>
            </span>
          </div>
        </div>

        {/* KPI Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="samay-card rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
              <span>Tokens Processed</span>
              <Zap className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
            </div>
            <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-emerald-50">
              {metrics.totalTokens.toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/65">
              {metrics.totalInputTokens.toLocaleString()} in · {metrics.totalOutputTokens.toLocaleString()} out
            </div>
          </div>

          <div className="samay-card rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
              <span>Cloud vs Local Runs</span>
              <Cloud className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
            </div>
            <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-emerald-50">
              {metrics.totalRequests.toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/65">
              {metrics.cloudRequests} cloud · {metrics.localRequests} local
            </div>
          </div>

          <div className="samay-card rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
              <span>Avg Model Latency</span>
              <Gauge className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
            </div>
            <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-emerald-50">
              {avgLatencyMs > 0 ? `${avgLatencyMs} ms` : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-emerald-200/65">
              Weighted across {modelRows.length} active model(s)
            </div>
          </div>

          <div className="samay-card rounded-2xl p-4 space-y-1">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
              <span>Offline Sync Queue</span>
              <HardDrive className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
            </div>
            <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-emerald-50">
              {sync.pendingActions.length} pending
            </div>
            <div className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/65">
              {metrics.offlineQueueSyncedCount} synced · SW {sync.serviceWorkerReady ? 'Ready' : 'Active'}
            </div>
          </div>
        </div>

        {/* Visual Breakdown Charts: By Model & By Workload Category */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="samay-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-emerald-300/80">
                Token Distribution by Model
              </h3>
              <Cpu className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="space-y-2.5">
              {modelRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-emerald-200/65">
                  Run Chat, Vibe Coding, Voice, or Research to populate live model metrics.
                </p>
              ) : (
                modelRows.map((row) => {
                  const widthPct = Math.max(8, Math.round((row.totalTokens / maxModelTokens) * 100));
                  return (
                    <div key={row.model} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-semibold text-slate-800 dark:text-emerald-100 truncate">
                          {row.model}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-emerald-200/75 shrink-0">
                          {row.totalTokens.toLocaleString()} tok · {row.requests} req · {row.avgLatencyMs}ms
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200/80 dark:bg-emerald-950 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.runtime === 'local'
                              ? 'bg-amber-500'
                              : 'bg-gradient-to-r from-[#0E3A5D] to-sky-500 dark:from-emerald-500 dark:to-teal-300'
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="samay-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-emerald-300/80">
                Tokens by Workload Category
              </h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/70">
                Free-tier optimized
              </span>
            </div>
            <div className="space-y-2.5">
              {categoryRows.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-emerald-200/65">No category activity yet.</p>
              ) : (
                categoryRows.map((cat) => {
                  const widthPct = Math.max(8, Math.round((cat.totalTokens / maxCatTokens) * 100));
                  return (
                    <div key={cat.name} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="capitalize font-semibold text-slate-800 dark:text-emerald-100">
                          {cat.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-emerald-200/75">
                          {cat.totalTokens.toLocaleString()} tok ({cat.requests} calls)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200/80 dark:bg-emerald-950 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-sky-500 dark:bg-emerald-400"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Background Offline Queue & Mobile Local AI Readiness Guide */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="samay-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-emerald-200">
                  Background Offline Sync Worker
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-emerald-200/65">
                  {sync.lastSyncedAt
                    ? `Last synced at ${new Date(sync.lastSyncedAt).toLocaleTimeString()}`
                    : 'Tracks offline edits & syncs automatically once online'}
                </p>
              </div>
              <button
                type="button"
                onClick={sync.triggerSyncNow}
                disabled={sync.isSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sync.isSyncing ? 'animate-spin' : ''}`} />
                <span>{sync.isSyncing ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            </div>

            {sync.pendingActions.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>All workspace files, reminders, and settings are synchronized with the server.</span>
              </div>
            ) : (
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {sync.pendingActions.map((act) => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-emerald-50 truncate">
                        {act.label}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-emerald-200/70">
                        {act.method} {act.url} · Retries: {act.retries}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void sync.removeAction(act.id)}
                      title="Remove queued item"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="samay-card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-emerald-200">
              <Smartphone className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
              <span>Offline Mode & Fast Mobile Models Guide</span>
            </div>
            <ul className="text-xs text-slate-600 dark:text-emerald-100/80 space-y-1.5 leading-relaxed list-disc list-inside">
              <li>
                <strong>Works offline right now:</strong> Service Worker caches SAMAY UI + IndexedDB stores your Workspace Files, Notes, Reminders, and Settings. Edits queue automatically and sync on reconnect.
              </li>
              <li>
                <strong>Fast lightweight cloud models:</strong> Use <span className="font-mono">gemini-3.1-flash-lite</span> or <span className="font-mono">gemini-4-hydrogen</span> for instant low-latency coding & mobile usage.
              </li>
              <li>
                <strong>100% offline mobile AI:</strong> Install SAMAY as a PWA above. For offline local LLM inference without internet, pair quantized 1B–4B models (Gemma 3, Qwen 2.5/3, or WebGPU/Ollama edge runners) on devices with 6GB+ RAM.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <form onSubmit={handleSave} className="samay-glass rounded-3xl p-5 sm:p-6 space-y-8">
        {/* Appearance & Personality */}
        <section className="space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-emerald-50">
            Appearance & Identity
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75">
                Interface Theme
              </label>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-emerald-950/70">
                {(['light', 'dark'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, theme: t }))}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-lg capitalize transition-colors cursor-pointer ${
                      draft.theme === t
                        ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 shadow-sm'
                        : 'text-slate-600 dark:text-emerald-200/75'
                    }`}
                  >
                    {t} Mode
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="set-mood"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
              >
                Default Conversational Mood
              </label>
              <select
                id="set-mood"
                value={draft.defaultMood}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, defaultMood: e.target.value as MoodMode }))
                }
                className="w-full rounded-xl border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-sm text-slate-900 dark:text-emerald-50"
              >
                <option value="adaptive">Adaptive (matches your cues)</option>
                <option value="focused">Focused</option>
                <option value="relaxed">Relaxed</option>
                <option value="direct">Direct</option>
                <option value="learning">Learning</option>
                <option value="brainstorming">Brainstorming</option>
                <option value="professional">Professional</option>
                <option value="calm">Calm</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="set-name"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
              >
                Your Name
              </label>
              <input
                id="set-name"
                value={draft.userProfile.name}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    userProfile: { ...d.userProfile, name: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-sm text-slate-900 dark:text-emerald-50"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="set-role"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
              >
                Role / Domain
              </label>
              <input
                id="set-role"
                value={draft.userProfile.role}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    userProfile: { ...d.userProfile, role: e.target.value },
                  }))
                }
                className="w-full rounded-xl border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-sm text-slate-900 dark:text-emerald-50"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="set-style"
              className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
            >
              Working Style Preference (injected into Context Assembly)
            </label>
            <textarea
              id="set-style"
              rows={2}
              value={draft.userProfile.workingStyle}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  userProfile: { ...d.userProfile, workingStyle: e.target.value },
                }))
              }
              className="w-full rounded-xl border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-sm text-slate-900 dark:text-emerald-50"
            />
          </div>
        </section>

        {/* SAMAY Voice Pipeline */}
        <section className="space-y-4 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-emerald-50">
              Voice Pipeline (Gemini 3.8 TTS & 3.5 Transcribe)
            </h2>
            <button
              type="button"
              onClick={() => void handleTestVoice()}
              disabled={testingVoice}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold samay-card text-slate-700 dark:text-emerald-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {testingVoice ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing...</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Preview Voice</span>
                </>
              )}
            </button>
          </div>

          {voiceError && <p className="text-xs text-rose-600 dark:text-rose-400">{voiceError}</p>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <label
                htmlFor="set-voice"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
              >
                Voice Persona
              </label>
              <select
                id="set-voice"
                value={draft.voiceName}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, voiceName: e.target.value as VoiceName }))
                }
                className="w-full rounded-xl border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-sm text-slate-900 dark:text-emerald-50"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} — {v.note}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="set-lang"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
              >
                Speech Recognition Language
              </label>
              <select
                id="set-lang"
                value={draft.voiceLanguage}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    voiceLanguage: e.target.value as SamaySettings['voiceLanguage'],
                  }))
                }
                className="w-full rounded-xl border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-sm text-slate-900 dark:text-emerald-50"
              >
                <option value="English">English</option>
                <option value="Nepali">Nepali</option>
                <option value="Hindi">Hindi</option>
                <option value="Multilingual">Multilingual Auto-Detect</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-emerald-100/85 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoSpeakReplies}
              onChange={(e) =>
                setDraft((d) => ({ ...d, autoSpeakReplies: e.target.checked }))
              }
              className="rounded border-slate-300 dark:border-emerald-500/40"
            />
            <span>Automatically speak assistant replies after each turn</span>
          </label>
        </section>

        {/* Brain Model Routing & Harness Limits */}
        <section className="space-y-4 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
          <h2 className="text-base font-semibold text-slate-900 dark:text-emerald-50">
            Brain Routing & Execution Budgets
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-emerald-200/75">
                  Max Concurrent Agents
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-emerald-50">
                  {draft.maxConcurrentAgents}
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={6}
                value={draft.maxConcurrentAgents}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    maxConcurrentAgents: Number(e.target.value),
                  }))
                }
                className="w-full accent-[#0E3A5D] dark:accent-emerald-400"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-emerald-200/75">
                  Context Token Budget
                </span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-emerald-50">
                  {draft.contextTokenBudget.toLocaleString()} tokens
                </span>
              </div>
              <input
                type="range"
                min={8000}
                max={128000}
                step={8000}
                value={draft.contextTokenBudget}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    contextTokenBudget: Number(e.target.value),
                  }))
                }
                className="w-full accent-[#0E3A5D] dark:accent-emerald-400"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-emerald-100/85 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableWebSearchInChat}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, enableWebSearchInChat: e.target.checked }))
                }
                className="rounded border-slate-300 dark:border-emerald-500/40"
              />
              <span>Allow Brain Router to automatically enable Google Search grounding on current-event queries</span>
            </label>

            <label className="flex items-center gap-3 text-sm text-slate-700 dark:text-emerald-100/85 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.requireApprovalForMediumRisk}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, requireApprovalForMediumRisk: e.target.checked }))
                }
                className="rounded border-slate-300 dark:border-emerald-500/40"
              />
              <span>Require explicit human approval for medium- and high-risk tool actions</span>
            </label>
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200/70 dark:border-emerald-400/15">
          {savedToast && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {sync.isOnline ? 'Preferences saved' : 'Saved locally · Queued for sync'}
            </span>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 transition-opacity cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
