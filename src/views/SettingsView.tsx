import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  Bell,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Cpu,
  Database,
  Download,
  HardDrive,
  Info,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  Power,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  AiOperationMode,
  MoodMode,
  NavSection,
  SamaySettings,
  SamayState,
  VoiceName,
} from '../../shared/types';
import { samayApi } from '../lib/api';
import {
  signInWithGoogleAccount,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  useGoogleAccount,
} from '../lib/googleDrive';
import {
  exportWorkspaceJsonBackup,
  syncSamayStateToCloud,
  useCloudSyncStatus,
} from '../lib/firestoreSync';
import {
  getNotificationPermission,
  requestNotificationPermission,
  sendBrowserNotification,
} from '../lib/notifications';
import { LOCAL_WEBGPU_MODELS, useLocalLlmStatus } from '../lib/localLlm';
import { useOfflineSyncStatus } from '../lib/offlineSync';
import { formatBatteryDuration, useBatteryStatus } from '../lib/useBatteryStatus';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ByokRoutingPanel } from '../components/ByokRoutingPanel';
import { useToast } from '../components/ToastProvider';

interface SettingsViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onNavigate?: (section: NavSection) => void;
  onOpenOnboarding?: () => void;
}

type SettingsTab = 'general' | 'byok' | 'ai-engine' | 'google' | 'telemetry';

const TABS: Array<{ id: SettingsTab; label: string; icon: typeof Sliders }> = [
  { id: 'byok', label: 'API Keys (BYOK)', icon: KeyRound },
  { id: 'general', label: 'General & Voice', icon: Sliders },
  { id: 'ai-engine', label: 'AI Engine', icon: Cpu },
  { id: 'google', label: 'Google & Drive', icon: HardDrive },
  { id: 'telemetry', label: 'Telemetry & Power', icon: Activity },
];

const OPERATION_MODES: Array<{
  id: AiOperationMode;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'cloud-first',
    title: 'Cloud-First',
    subtitle: 'Routes to free Gemini models first, falling back to local WebGPU when offline.',
  },
  {
    id: 'hybrid',
    title: 'Hybrid',
    subtitle: 'Runs quick text chat & code checks locally when loaded; uses Cloud for search & vision.',
  },
  {
    id: 'offline-only',
    title: 'Offline-Only',
    subtitle: 'Zero cloud AI traffic. Runs chat & code analysis on-device via Transformers.js WebGPU.',
  },
];

const VOICES: Array<{ id: VoiceName; note: string }> = [
  { id: 'Kore', note: 'Clear, balanced, calm' },
  { id: 'Puck', note: 'Warm, upbeat collaborator' },
  { id: 'Charon', note: 'Grounded, steady, analytical' },
  { id: 'Fenrir', note: 'Crisp, direct cadence' },
  { id: 'Zephyr', note: 'Soft, relaxed tone' },
];

const MOOD_PROFILES: Array<{ id: MoodMode; label: string; hint: string }> = [
  { id: 'adaptive', label: 'Adaptive (Auto)', hint: 'Reads how you speak and shifts tone live.' },
  { id: 'focused', label: 'Focused', hint: 'Structured, action-first, minimal small talk.' },
  { id: 'professional', label: 'Executive', hint: 'Polished, concise, decision-ready.' },
  { id: 'direct', label: 'Direct', hint: 'Straight to the answer with zero filler.' },
  { id: 'relaxed', label: 'Relaxed', hint: 'Warm, conversational co-pilot cadence.' },
  { id: 'brainstorming', label: 'Brainstorming', hint: 'Creative angles and trade-off exploration.' },
  { id: 'learning', label: 'Learning', hint: 'Step-by-step mental models and clarity.' },
  { id: 'calm', label: 'Calm', hint: 'Unhurried, grounded, low-stimulation support.' },
];

const WORKING_STYLE_PRESETS: Array<{
  id: string;
  label: string;
  roleHint: string;
  instruction: string;
}> = [
  {
    id: 'executive',
    label: 'Executive Concise',
    roleHint: 'Lead with answer, 3-bullet action summary',
    instruction:
      'Lead with the direct conclusion first, followed by structured bullet points and concrete next steps. Avoid filler, distinguish verified facts from assumptions, and keep prose crisp.',
  },
  {
    id: 'engineer',
    label: 'Principal Engineer',
    roleHint: 'Architecture tradeoffs, clean runnable code',
    instruction:
      'Respond like a senior staff engineer: prioritize type safety, edge cases, clear architecture tradeoffs, and production-ready code without unnecessary preamble.',
  },
  {
    id: 'kopila-bilingual',
    label: 'Kopila Bilingual (NE + EN)',
    roleHint: 'Natural Nepali & English situational tone',
    instruction:
      'Act as Kopila powered by Open Jarvis: adapt naturally between clear Nepali and English depending on how I speak, matching my energy and urgency while staying calm and actionable.',
  },
  {
    id: 'researcher',
    label: 'Evidence Researcher',
    roleHint: 'Verified sources, explicit uncertainty',
    instruction:
      'Prioritize verified evidence, cite sources accurately, explicitly separate confirmed facts from hypotheses, and summarize key limitations clearly.',
  },
];

export function SettingsView({
  state,
  onStateChange,
  onNavigate,
  onOpenOnboarding,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('byok');
  const [draft, setDraft] = useState<SamaySettings>(state.settings);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [showUnverifiedHelp, setShowUnverifiedHelp] = useState(false);
  const [googleNotice, setGoogleNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [notifPerm, setNotifPerm] = useState(getNotificationPermission());

  // Keep local draft synced whenever settings change externally (e.g. header theme toggle)
  useEffect(() => {
    setDraft(state.settings);
  }, [state.settings]);

  const sync = useOfflineSyncStatus();
  const cloudSync = useCloudSyncStatus();
  const localLlm = useLocalLlmStatus();
  const battery = useBatteryStatus();
  const google = useGoogleAccount();
  const { notify } = useToast();

  const handleManualCloudSync = async () => {
    const ok = await syncSamayStateToCloud(state, { force: true });
    if (ok) {
      notify({
        tone: 'success',
        title: 'Cloud Firestore Synced',
        description: 'Projects, memories, reminders, automations, and chats are backed up.',
      });
    } else {
      notify({
        tone: 'warning',
        title: 'Cloud Sync Paused',
        description: google.user
          ? 'Verify connectivity or retry in a moment.'
          : 'Sign in with Google above to activate per-user Cloud Firestore sync.',
      });
    }
  };

  const handleEnableNotifications = async () => {
    const res = await requestNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      sendBrowserNotification('SAMAY Notifications Enabled', {
        body: 'Due reminders and completed workflows will notify you automatically.',
      });
      notify({
        tone: 'success',
        title: 'Browser Alerts Active',
        description: 'Real OS/browser notifications are now enabled.',
      });
    }
  };

  const handleExportBackup = () => {
    exportWorkspaceJsonBackup(state);
    notify({
      tone: 'success',
      title: 'Workspace Backup Downloaded',
      description: 'Saved full SAMAY JSON backup to your device.',
    });
  };

  const activeMode: AiOperationMode = draft.aiOperationMode || 'cloud-first';
  const selectedLocalModel = draft.localModelId || LOCAL_WEBGPU_MODELS[0].id;

  const handleImmediateSettingPatch = async (patch: Partial<SamaySettings>) => {
    const merged: SamaySettings = {
      ...draft,
      ...patch,
      routingModels: patch.routingModels
        ? { ...draft.routingModels, ...patch.routingModels }
        : draft.routingModels,
      hybridRouting: patch.hybridRouting
        ? { ...draft.hybridRouting, ...patch.hybridRouting }
        : draft.hybridRouting,
      userProfile: patch.userProfile
        ? { ...draft.userProfile, ...patch.userProfile }
        : draft.userProfile,
    };
    setDraft(merged);
    if (patch.theme) {
      document.documentElement.classList.toggle('dark', patch.theme === 'dark');
    }
    onStateChange({ ...state, settings: merged });
    try {
      const { state: persisted } = await samayApi.updateSettings(patch);
      onStateChange(persisted);
    } catch {
      // keep optimistic update locally
    }
  };

  const handleSelectOperationMode = async (mode: AiOperationMode) => {
    setDraft((d) => ({ ...d, aiOperationMode: mode }));
    samayApi.setAiRuntimeConfig(mode, selectedLocalModel);
    setSwitchingMode(true);
    try {
      const { state: next } = await samayApi.updateSettings({ aiOperationMode: mode });
      onStateChange(next);
    } catch {
      // optimistic mode stays active locally
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleSelectLocalModel = async (modelId: string) => {
    setDraft((d) => ({ ...d, localModelId: modelId }));
    samayApi.setAiRuntimeConfig(activeMode, modelId);
    try {
      const { state: next } = await samayApi.updateSettings({ localModelId: modelId });
      onStateChange(next);
    } catch {
      // ignore offline error
    }
  };

  const handleDirectGoogleSignIn = async () => {
    setGoogleBusy(true);
    setGoogleNotice(null);
    try {
      const { user } = await signInWithGoogleAccount();
      if (user.displayName || user.email || user.photoURL) {
        const { state: next } = await samayApi.updateProfile({
          name: user.displayName || state.settings.userProfile.name,
          email: user.email || state.settings.userProfile.email,
          avatarUrl: user.photoURL || state.settings.userProfile.avatarUrl,
        });
        onStateChange(next);
      }
      setGoogleNotice({
        kind: 'ok',
        text: `Signed in directly with Google as ${user.email || user.displayName}.`,
      });
    } catch (err) {
      setGoogleNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Google sign-in was cancelled.',
      });
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleConnect = async (readOnlyOnly: boolean) => {
    setGoogleBusy(true);
    setGoogleNotice(null);
    try {
      const { user } = await signInWithGoogleDrive({ readOnlyOnly });
      if (user.displayName || user.email || user.photoURL) {
        const { state: next } = await samayApi.updateProfile({
          name: user.displayName || state.settings.userProfile.name,
          email: user.email || state.settings.userProfile.email,
          avatarUrl: user.photoURL || state.settings.userProfile.avatarUrl,
        });
        onStateChange(next);
      }
      setGoogleNotice({
        kind: 'ok',
        text: readOnlyOnly
          ? `Connected Google Drive (Read-Only) as ${user.email || user.displayName}.`
          : `Connected Google Account & Drive as ${user.email || user.displayName}.`,
      });
    } catch (err) {
      setGoogleNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Google Drive authorization was cancelled.',
      });
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    await signOutGoogleDrive();
    setGoogleNotice({ kind: 'ok', text: 'Disconnected Google Account and cleared Drive session.' });
  };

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

  const maxModelTokens = Math.max(1, ...modelRows.map((m) => m.totalTokens));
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
        `Hello ${draft.userProfile.name}. SAMAY voice is ready with the ${draft.voiceName} persona.`,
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
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Clean Page Title + Segmented Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-slate-950 dark:text-emerald-50">
            Settings
          </h1>
          <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
            API keys (BYOK), AI models, voice preferences, Google Drive, and telemetry.
          </p>
        </div>

        <nav
          role="tablist"
          aria-label="Settings sections"
          className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/60 dark:bg-emerald-950/70 border border-slate-200/70 dark:border-emerald-400/15 overflow-x-auto"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-950 dark:hover:text-emerald-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* TAB 1: GENERAL & VOICE */}
      {activeTab === 'general' && (
        <form
          onSubmit={handleSave}
          className="samay-glass rounded-2xl p-5 sm:p-6 space-y-7 border border-slate-200/75 dark:border-emerald-400/15"
        >
          <section className="space-y-5">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                Appearance &amp; Conversational Mode
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
                Changes apply immediately across Chat, Voice, and Open Jarvis × Kopila.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75">
                  Theme
                </label>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-emerald-950/70 border border-slate-200/60 dark:border-emerald-400/15">
                  {(['light', 'dark'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => void handleImmediateSettingPatch({ theme: t })}
                      className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                        draft.theme === t
                          ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 shadow-xs font-semibold'
                          : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-900 dark:hover:text-emerald-100'
                      }`}
                    >
                      {t === 'light' ? 'Light (Day)' : 'Dark (Night)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="set-mood"
                  className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
                >
                  Conversational Mode
                </label>
                <select
                  id="set-mood"
                  value={draft.defaultMood}
                  onChange={(e) =>
                    void handleImmediateSettingPatch({
                      defaultMood: e.target.value as MoodMode,
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50"
                >
                  {MOOD_PROFILES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.hint}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Structured Professional Working Style Architect */}
            <div className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                    Working Style &amp; Persona Blueprint
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
                    Select a professional communication posture or refine your custom directive below.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {WORKING_STYLE_PRESETS.map((preset) => {
                  const isActive =
                    draft.userProfile.workingStyle.trim() === preset.instruction.trim();
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        void handleImmediateSettingPatch({
                          userProfile: {
                            ...draft.userProfile,
                            workingStyle: preset.instruction,
                          },
                        })
                      }
                      className={`text-left rounded-xl px-3.5 py-2.5 border transition-colors cursor-pointer ${
                        isActive
                          ? 'border-[#0E3A5D] bg-[#0E3A5D]/6 dark:border-emerald-400 dark:bg-emerald-500/12'
                          : 'border-slate-200/80 dark:border-emerald-400/15 bg-white/65 dark:bg-[#051811]/65 hover:border-slate-300 dark:hover:border-emerald-400/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-emerald-50">
                          {preset.label}
                        </span>
                        {isActive && (
                          <span className="text-[10px] font-medium text-[#0E3A5D] dark:text-emerald-300">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-emerald-200/70 mt-0.5">
                        {preset.roleHint}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="set-style"
                  className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
                >
                  Custom Working Style Directive
                </label>
                <textarea
                  id="set-style"
                  rows={3}
                  value={draft.userProfile.workingStyle}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      userProfile: { ...d.userProfile, workingStyle: e.target.value },
                    }))
                  }
                  placeholder="Describe how SAMAY & Kopila should structure answers, tone, and evidence..."
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2.5 text-xs leading-relaxed text-slate-900 dark:text-emerald-50"
                />
              </div>
            </div>
          </section>

          <section className="space-y-4 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                Voice &amp; Speech
              </h2>
              <button
                type="button"
                onClick={() => void handleTestVoice()}
                disabled={testingVoice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/20 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 disabled:opacity-50 cursor-pointer"
              >
                {testingVoice ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5" />
                )}
                <span>{testingVoice ? 'Synthesizing...' : 'Preview Voice'}</span>
              </button>
            </div>

            {voiceError && <p className="text-xs text-rose-600 dark:text-rose-400">{voiceError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50"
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
                  Speech Language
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
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50"
                >
                  <option value="English">English</option>
                  <option value="Nepali">Nepali</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Multilingual">Multilingual Auto-Detect</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-emerald-100/85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.autoSpeakReplies}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, autoSpeakReplies: e.target.checked }))
                  }
                  className="rounded border-slate-300 dark:border-emerald-500/40"
                />
                <span>Speak assistant replies automatically</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-emerald-100/85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.enableWebSearchInChat}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, enableWebSearchInChat: e.target.checked }))
                  }
                  className="rounded border-slate-300 dark:border-emerald-500/40"
                />
                <span>Enable live Google Search grounding for current-event queries</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-emerald-100/85 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.requireApprovalForMediumRisk}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, requireApprovalForMediumRisk: e.target.checked }))
                  }
                  className="rounded border-slate-300 dark:border-emerald-500/40"
                />
                <span>Require human approval before medium- or high-risk tool actions</span>
              </label>
            </div>
          </section>

          <section className="space-y-4 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                Execution Budgets
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-emerald-200/65 mt-0.5">
                Optional advanced limits for parallel AI agents and memory context size.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-emerald-200/75">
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
                    setDraft((d) => ({ ...d, maxConcurrentAgents: Number(e.target.value) }))
                  }
                  className="w-full accent-[#0E3A5D] dark:accent-emerald-400"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-emerald-200/75">
                    Context Token Budget
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-emerald-50">
                    {draft.contextTokenBudget.toLocaleString()}
                  </span>
                </div>
                <input
                  type="range"
                  min={8000}
                  max={128000}
                  step={8000}
                  value={draft.contextTokenBudget}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, contextTokenBudget: Number(e.target.value) }))
                  }
                  className="w-full accent-[#0E3A5D] dark:accent-emerald-400"
                />
              </div>
            </div>
          </section>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200/70 dark:border-emerald-400/15">
            {savedToast && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {sync.isOnline ? 'Settings saved' : 'Saved offline · Queued for sync'}
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 2: BYOK MULTI-KEY VAULT, LATEST MODELS & HYBRID ROUTING */}
      {activeTab === 'byok' && (
        <ByokRoutingPanel
          state={state}
          draft={draft}
          onPatchSettings={handleImmediateSettingPatch}
          onStateChange={onStateChange}
        />
      )}

      {/* TAB 3: AI OPERATION MODE & LOCAL WEBGPU ENGINE */}
      {activeTab === 'ai-engine' && (
        <div className="samay-glass rounded-2xl p-5 sm:p-6 space-y-6 border border-slate-200/75 dark:border-emerald-400/15">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                AI Operation Mode
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
                Choose how SAMAY balances cloud Gemini models and on-device WebGPU inference.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-emerald-300">
              {localLlm.webgpuSupported === null
                ? 'Checking WebGPU...'
                : localLlm.webgpuSupported
                ? 'WebGPU Ready'
                : 'WASM Fallback'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {OPERATION_MODES.map((m) => {
              const active = activeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={switchingMode}
                  onClick={() => void handleSelectOperationMode(m.id)}
                  className={`text-left rounded-xl p-4 border transition-all cursor-pointer space-y-1.5 ${
                    active
                      ? 'bg-[#0E3A5D] text-white border-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 dark:border-emerald-400'
                      : 'bg-white/70 dark:bg-[#051811]/70 border-slate-200/80 dark:border-emerald-400/15 hover:border-slate-300 dark:hover:border-emerald-400/35'
                  }`}
                >
                  <div className="flex items-center gap-2 font-display text-xs font-bold">
                    {m.id === 'cloud-first' ? (
                      <Cloud className="w-3.5 h-3.5" />
                    ) : m.id === 'hybrid' ? (
                      <Layers className="w-3.5 h-3.5" />
                    ) : (
                      <CloudOff className="w-3.5 h-3.5" />
                    )}
                    <span>{m.title}</span>
                  </div>
                  <p
                    className={`text-[11px] leading-relaxed ${
                      active
                        ? 'text-white/85 dark:text-emerald-950/85'
                        : 'text-slate-500 dark:text-emerald-200/70'
                    }`}
                  >
                    {m.subtitle}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                  Local WebGPU Model (Transformers.js)
                </h3>
                <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                  Cached in your browser for offline chat and code analysis.
                  {localLlm.loadedModelId ? ` · Loaded on ${localLlm.device.toUpperCase()}` : ''}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={localLlm.status === 'loading' || localLlm.status === 'generating'}
                  onClick={() => void localLlm.loadModel(selectedLocalModel)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {localLlm.status === 'loading' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {localLlm.status === 'loading'
                      ? `Loading ${localLlm.progress}%`
                      : localLlm.loadedModelId === selectedLocalModel
                      ? 'Model Ready'
                      : 'Download & Load'}
                  </span>
                </button>

                {localLlm.loadedModelId && (
                  <button
                    type="button"
                    onClick={() => localLlm.unloadModel()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-emerald-400/20 text-xs font-medium text-slate-600 dark:text-emerald-200 hover:text-rose-600 cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>Unload</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {LOCAL_WEBGPU_MODELS.map((model) => {
                const selected = selectedLocalModel === model.id;
                return (
                  <button
                    key={model.id}
                    type="button"
                    onClick={() => void handleSelectLocalModel(model.id)}
                    className={`text-left rounded-xl p-3 border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#0E3A5D] bg-sky-500/8 dark:border-emerald-400 dark:bg-emerald-500/12'
                        : 'border-slate-200/75 dark:border-emerald-400/15 bg-white/60 dark:bg-[#051811]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-emerald-50 truncate">
                        {model.label.split(' (')[0]}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-emerald-300 shrink-0">
                        {model.sizeHint}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-emerald-200/70 mt-1">
                      {model.specialty}
                    </p>
                  </button>
                );
              })}
            </div>

            {localLlm.status === 'loading' && (
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-emerald-950 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0E3A5D] dark:bg-emerald-400 transition-all duration-200"
                  style={{ width: `${Math.max(4, localLlm.progress)}%` }}
                />
              </div>
            )}

            <p
              className={`text-xs font-mono ${
                localLlm.error
                  ? 'text-rose-600 dark:text-rose-300'
                  : 'text-slate-500 dark:text-emerald-200/75'
              }`}
            >
              {localLlm.statusMessage}
            </p>
          </div>
        </div>
      )}

      {/* TAB 3: GOOGLE LOGIN & GOOGLE DRIVE OAUTH */}
      {activeTab === 'google' && (
        <div className="samay-glass rounded-2xl p-5 sm:p-6 space-y-6 border border-slate-200/75 dark:border-emerald-400/15">
          <div className="space-y-1">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
              Google Account &amp; Drive Access
            </h2>
            <p className="text-xs text-slate-500 dark:text-emerald-200/70">
              Sign in with Google to connect your profile and securely authorize Google Drive access in memory.
            </p>
          </div>

          {googleNotice && (
            <div
              className={`rounded-lg px-3.5 py-2.5 text-xs font-medium ${
                googleNotice.kind === 'ok'
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
              }`}
            >
              {googleNotice.text}
            </div>
          )}

          {google.user ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 py-3 border-y border-slate-200/70 dark:border-emerald-400/15">
                <div className="flex items-center gap-3 min-w-0">
                  {google.user.photoURL ? (
                    <img
                      src={google.user.photoURL}
                      alt={google.user.displayName || 'Google User'}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-emerald-400/25 shrink-0"
                    />
                  ) : (
                    <span className="w-10 h-10 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-sm font-bold shrink-0">
                      G
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50 truncate">
                      {google.user.displayName || 'Google Account'}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-emerald-200/70 truncate">
                      {google.user.email} ·{' '}
                      {google.hasDriveToken
                        ? google.scopeMode === 'readonly'
                          ? 'Drive Read-Only active'
                          : 'Drive Read & Workspace Save active'
                        : 'Direct Google Login active'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!google.hasDriveToken ? (
                    <button
                      type="button"
                      disabled={googleBusy}
                      onClick={() => void handleGoogleConnect(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer disabled:opacity-60"
                    >
                      <HardDrive className="w-3.5 h-3.5" />
                      <span>Connect Google Drive (Read-Only)</span>
                    </button>
                  ) : (
                    onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('files')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer"
                      >
                        <span>Open Google Drive Tab</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => void handleGoogleDisconnect()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/20 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>

              <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-emerald-200/75">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Drive access tokens stay strictly in memory for the active tab and clear automatically on sign-out.
                </span>
              </div>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div className="flex flex-wrap items-center gap-3">
                {/* Direct Google Sign-In (Profile & Email — no restricted Drive warning) */}
                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() => void handleDirectGoogleSignIn()}
                  className="inline-flex items-center gap-3 px-4 py-2.5 rounded-full bg-white text-[#1f1f1f] border border-[#747775] shadow-xs hover:bg-[#f8f9fa] active:bg-[#eef1f4] transition-colors font-medium text-xs sm:text-sm cursor-pointer disabled:opacity-60"
                >
                  {googleBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#4285F4]" />
                  ) : (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-4 h-4 block shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  )}
                  <span>Sign in with Google</span>
                </button>

                <button
                  type="button"
                  disabled={googleBusy}
                  onClick={() => void handleGoogleConnect(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full text-xs font-medium border border-slate-200 dark:border-emerald-400/20 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer disabled:opacity-60"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Connect Google Drive (Read-Only)</span>
                </button>
              </div>

              <p className="text-xs text-slate-500 dark:text-emerald-200/70 leading-relaxed max-w-xl">
                Use <strong className="text-slate-700 dark:text-emerald-100">Sign in with Google</strong> for instant account sync without Drive prompts, or authorize{' '}
                <strong className="text-slate-700 dark:text-emerald-100">Google Drive (Read-Only)</strong> to browse Drive files with native icons.
              </p>
            </div>
          )}

          {/* Plain-Language Guide for "Google hasn't verified this app" Notice */}
          <div className="pt-4 border-t border-slate-200/70 dark:border-emerald-400/15">
            <button
              type="button"
              onClick={() => setShowUnverifiedHelp((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left text-xs font-medium text-slate-700 dark:text-emerald-100 hover:text-slate-950 dark:hover:text-emerald-50 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Info className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400 shrink-0" />
                <span>Why does &ldquo;Google hasn&apos;t verified this app&rdquo; appear when connecting Drive?</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showUnverifiedHelp ? 'rotate-180' : ''}`}
              />
            </button>

            {showUnverifiedHelp && (
              <div className="mt-3 space-y-2 text-xs text-slate-600 dark:text-emerald-200/75 leading-relaxed">
                <p>
                  Because this is your personal/development app requesting Google Drive access before public Google OAuth review, Google displays its standard safety screen. It does <strong>not</strong> mean the app is broken or unsafe.
                </p>
                <p>
                  <strong>How to continue safely (Testing / Personal Use):</strong> On that Google screen, click <strong>Advanced</strong> → <strong>Go to your app</strong> → <strong>Continue</strong>. For normal profile sign-in without Drive permissions, simply use <strong>Sign in with Google</strong> above.
                </p>
              </div>
            )}
          </div>

          {/* Per-User Cloud Firestore Sync, Backup & Alerts */}
          <div className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                    Per-User Cloud Firestore Sync &amp; Backup
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                  {cloudSync.status === 'synced'
                    ? `Synced to your isolated cloud space${
                        cloudSync.lastSyncedAt
                          ? ` · ${new Date(cloudSync.lastSyncedAt).toLocaleTimeString()}`
                          : ''
                      }`
                    : cloudSync.status === 'syncing'
                    ? 'Synchronizing workspace to Cloud Firestore...'
                    : cloudSync.status === 'offline'
                    ? 'Offline — changes cached locally until reconnected.'
                    : cloudSync.status === 'error'
                    ? cloudSync.errorMessage || 'Cloud sync encountered an error.'
                    : 'Sign in with Google above to sync your projects, memories, reminders, automations, and chats across devices.'}
                </p>
              </div>

              <span className="text-xs font-mono font-semibold text-slate-600 dark:text-emerald-300 capitalize">
                {cloudSync.status}
              </span>
            </div>

            {cloudSync.userId && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs font-mono tabular-nums">
                <div className="rounded-xl samay-card px-3 py-2">
                  <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Projects</div>
                  <div className="font-bold text-slate-900 dark:text-emerald-50">
                    {cloudSync.syncedCounts.projects}
                  </div>
                </div>
                <div className="rounded-xl samay-card px-3 py-2">
                  <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Memories</div>
                  <div className="font-bold text-slate-900 dark:text-emerald-50">
                    {cloudSync.syncedCounts.memories}
                  </div>
                </div>
                <div className="rounded-xl samay-card px-3 py-2">
                  <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Reminders</div>
                  <div className="font-bold text-slate-900 dark:text-emerald-50">
                    {cloudSync.syncedCounts.reminders}
                  </div>
                </div>
                <div className="rounded-xl samay-card px-3 py-2">
                  <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Workflows</div>
                  <div className="font-bold text-slate-900 dark:text-emerald-50">
                    {cloudSync.syncedCounts.automations}
                  </div>
                </div>
                <div className="rounded-xl samay-card px-3 py-2">
                  <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Chats</div>
                  <div className="font-bold text-slate-900 dark:text-emerald-50">
                    {cloudSync.syncedCounts.conversations}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={cloudSync.status === 'syncing' || !google.user}
                onClick={() => void handleManualCloudSync()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-45 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${cloudSync.status === 'syncing' ? 'animate-spin' : ''}`}
                />
                <span>Sync to Cloud Now</span>
              </button>

              <button
                type="button"
                onClick={handleExportBackup}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:border-slate-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON Backup</span>
              </button>

              <button
                type="button"
                disabled={notifPerm === 'granted' || notifPerm === 'unsupported'}
                onClick={() => void handleEnableNotifications()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 disabled:opacity-60 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>
                  {notifPerm === 'granted'
                    ? 'Browser Alerts On'
                    : notifPerm === 'unsupported'
                    ? 'Alerts Unavailable'
                    : 'Enable Browser Alerts'}
                </span>
              </button>

              {onOpenOnboarding && (
                <button
                  type="button"
                  onClick={onOpenOnboarding}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:border-slate-300 dark:hover:border-emerald-400/40 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Re-run Setup Wizard</span>
                </button>
              )}
            </div>
          </div>

          {/* Installable PWA App Row */}
          <div className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                Install SAMAY App (PWA)
              </h3>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Install as a standalone desktop or mobile app with offline caching.
              </p>
            </div>
            <PWAInstallButton />
          </div>
        </div>
      )}

      {/* TAB 4: TELEMETRY, BATTERY POWER & OFFLINE SYNC */}
      {activeTab === 'telemetry' && (
        <div className="samay-glass rounded-2xl p-5 sm:p-6 space-y-6 border border-slate-200/75 dark:border-emerald-400/15">
          {/* Device Battery & Offline AI Energy Monitor */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {battery.charging ? (
                  <BatteryCharging className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : (battery.level ?? 100) <= 15 ? (
                  <BatteryWarning className="w-4 h-4 text-rose-500" />
                ) : (battery.level ?? 100) <= 35 ? (
                  <BatteryLow className="w-4 h-4 text-amber-500" />
                ) : (battery.level ?? 100) <= 75 ? (
                  <BatteryMedium className="w-4 h-4 text-slate-700 dark:text-emerald-300" />
                ) : (
                  <BatteryFull className="w-4 h-4 text-slate-700 dark:text-emerald-300" />
                )}
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                  Device Battery &amp; Energy
                </h2>
              </div>

              <span className="text-xs font-mono text-slate-500 dark:text-emerald-300">
                {battery.advisoryLabel}
              </span>
            </div>

            {battery.supported && battery.level !== null && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-emerald-50">
                    {battery.level}% {battery.charging ? '· Charging' : '· Discharging'}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-emerald-200/70">
                    {battery.charging
                      ? formatBatteryDuration(battery.chargingTime)
                        ? `${formatBatteryDuration(battery.chargingTime)} to full`
                        : 'Plugged in'
                      : formatBatteryDuration(battery.dischargingTime)
                      ? `~${formatBatteryDuration(battery.dischargingTime)} left`
                      : 'Monitoring'}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-emerald-950 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      battery.charging
                        ? 'bg-emerald-500'
                        : battery.level <= 20
                        ? 'bg-rose-500'
                        : battery.level <= 45
                        ? 'bg-amber-500'
                        : 'bg-[#0E3A5D] dark:bg-emerald-400'
                    }`}
                    style={{ width: `${Math.max(4, battery.level)}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                {battery.advisoryDetail}
              </p>
              {battery.supported &&
                !battery.charging &&
                battery.powerAdvisory === 'low-power' &&
                activeMode !== 'cloud-first' && (
                  <button
                    type="button"
                    disabled={switchingMode}
                    onClick={() => void handleSelectOperationMode('cloud-first')}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer shrink-0"
                  >
                    Switch to Cloud-First
                  </button>
                )}
            </div>
          </section>

          {/* Clean Hairline KPI Row */}
          <section className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                Tokens Processed
              </div>
              <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5">
                {metrics.totalTokens.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                Cloud / Local Calls
              </div>
              <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5">
                {metrics.cloudRequests} / {metrics.localRequests}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                Avg Latency
              </div>
              <div className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5">
                {avgLatencyMs > 0 ? `${avgLatencyMs}ms` : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                Connectivity
              </div>
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-emerald-50 mt-1">
                {sync.isOnline ? 'Online' : 'Offline'} · {sync.pendingActions.length} queued
              </div>
            </div>
          </section>

          {/* Model Usage Bars */}
          {modelRows.length > 0 && (
            <section className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                Usage by Model
              </h3>
              <div className="space-y-2.5">
                {modelRows.map((row) => {
                  const widthPct = Math.max(6, Math.round((row.totalTokens / maxModelTokens) * 100));
                  return (
                    <div key={row.model} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-slate-800 dark:text-emerald-100 truncate">
                          {row.model}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-emerald-200/70 shrink-0 tabular-nums">
                          {row.totalTokens.toLocaleString()} tok · {row.requests} req · {row.avgLatencyMs}ms
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-emerald-950 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.runtime === 'local'
                              ? 'bg-amber-500'
                              : 'bg-[#0E3A5D] dark:bg-emerald-400'
                          }`}
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Offline Sync Worker Controls */}
          <section className="pt-5 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-emerald-50">
                  Background Sync Queue
                </h3>
                <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                  {sync.lastSyncedAt
                    ? `Last synced ${new Date(sync.lastSyncedAt).toLocaleTimeString()}`
                    : 'Offline edits sync automatically when connectivity returns.'}
                </p>
              </div>
              <button
                type="button"
                onClick={sync.triggerSyncNow}
                disabled={sync.isSyncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${sync.isSyncing ? 'animate-spin' : ''}`} />
                <span>{sync.isSyncing ? 'Syncing...' : 'Sync Now'}</span>
              </button>
            </div>

            {sync.pendingActions.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>All workspace changes are synced.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-emerald-400/15">
                {sync.pendingActions.map((act) => (
                  <div key={act.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-emerald-50 truncate">
                        {act.label}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/70">
                        {act.method} {act.url}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void sync.removeAction(act.id)}
                      aria-label="Remove queued sync action"
                      className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
