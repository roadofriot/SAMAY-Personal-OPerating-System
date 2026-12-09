import { useState } from 'react';
import {
  ArrowRight,
  Bell,
  Check,
  Cloud,
  Cpu,
  Globe,
  Loader2,
  ShieldCheck,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import type { AiOperationMode, SamaySettings, SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';
import { signInWithGoogleAccount, useGoogleAccount } from '../lib/googleDrive';
import { setOnboardingCompletedLocally, syncSamayStateToCloud } from '../lib/firestoreSync';
import {
  getNotificationPermission,
  requestNotificationPermission,
} from '../lib/notifications';
import { useToast } from './ToastProvider';

interface OnboardingWizardProps {
  open: boolean;
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onClose: () => void;
}

const AI_MODES: Array<{
  id: AiOperationMode;
  label: string;
  detail: string;
}> = [
  {
    id: 'cloud-first',
    label: 'Cloud-First',
    detail: 'Gemini 4 + Live Voice + Web Search with automatic offline fallback.',
  },
  {
    id: 'hybrid',
    label: 'Hybrid Smart',
    detail: 'Fast local WebGPU for quick replies, cloud Gemini for coding & research.',
  },
  {
    id: 'offline-only',
    label: 'Offline-Only',
    detail: '100% on-device local WebGPU privacy mode with zero external requests.',
  },
];

const LANGUAGES: Array<{ id: SamaySettings['voiceLanguage']; label: string }> = [
  { id: 'Multilingual', label: 'English + नेपाली (Auto)' },
  { id: 'English', label: 'English' },
  { id: 'Nepali', label: 'नेपाली (Nepali)' },
  { id: 'Hindi', label: 'हिन्दी (Hindi)' },
];

export function OnboardingWizard({
  open,
  state,
  onStateChange,
  onClose,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState(state.settings.userProfile.name || '');
  const [workingStyle, setWorkingStyle] = useState(
    state.settings.userProfile.workingStyle || 'Direct, practical, structured'
  );
  const [aiMode, setAiMode] = useState<AiOperationMode>(
    state.settings.aiOperationMode || 'cloud-first'
  );
  const [voiceLanguage, setVoiceLanguage] = useState<SamaySettings['voiceLanguage']>(
    state.settings.voiceLanguage || 'Multilingual'
  );
  const [notifPermission, setNotifPermission] = useState(getNotificationPermission());
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [saving, setSaving] = useState(false);

  const googleAccount = useGoogleAccount();
  const { notify } = useToast();

  if (!open) return null;

  const handleEnableNotifications = async () => {
    const res = await requestNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') {
      notify({
        tone: 'success',
        title: 'Browser Notifications Enabled',
        description: 'SAMAY will alert you when reminders or scheduled workflows finish.',
      });
    } else if (res === 'denied') {
      notify({
        tone: 'warning',
        title: 'Notifications Blocked',
        description: 'You can re-enable alerts anytime in your browser site settings.',
      });
    }
  };

  const handleConnectGoogle = async () => {
    setConnectingGoogle(true);
    try {
      await signInWithGoogleAccount();
      notify({
        tone: 'success',
        title: 'Google Account Connected',
        description: 'Per-user Cloud Firestore sync is now active for your account.',
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Google Sign-In Cancelled',
        description:
          err instanceof Error
            ? err.message
            : 'You can continue locally and sign in anytime from Profile or Settings.',
      });
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const { state: updated } = await samayApi.updateSettings({
        aiOperationMode: aiMode,
        voiceLanguage,
        userProfile: {
          ...state.settings.userProfile,
          name: name.trim() || state.settings.userProfile.name,
          workingStyle: workingStyle.trim() || state.settings.userProfile.workingStyle,
        },
      });
      onStateChange(updated);
      setOnboardingCompletedLocally(true);
      if (googleAccount.user) {
        void syncSamayStateToCloud(updated, {
          force: true,
          notificationsEnabled: notifPermission === 'granted',
        });
      }
      notify({
        tone: 'success',
        title: 'SAMAY Workspace Ready',
        description: 'Preferences saved. Press ? anytime for the Voice Commands Cheat Sheet.',
      });
      onClose();
    } catch {
      setOnboardingCompletedLocally(true);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSkip = () => {
    setOnboardingCompletedLocally(true);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="samay-onboarding-title"
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center samay-safe-modal bg-slate-950/60 backdrop-blur-md"
    >
      <div className="w-full max-w-xl max-h-[90dvh] flex flex-col samay-glass rounded-3xl border border-slate-200/80 dark:border-emerald-400/20 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-2xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2
                id="samay-onboarding-title"
                className="font-display text-base font-bold text-slate-900 dark:text-emerald-50 truncate"
              >
                Welcome to SAMAY OS
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Step {step} of 3 · Personalize your AI workspace
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            aria-label="Skip setup"
            className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] rounded-xl flex items-center justify-center text-slate-500 dark:text-emerald-200 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Strip */}
        <div className="px-5 pt-3 flex items-center gap-2 shrink-0" aria-hidden="true">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-1 flex-1 rounded-full transition-colors ${
                n <= step
                  ? 'bg-[#0E3A5D] dark:bg-emerald-400'
                  : 'bg-slate-200 dark:bg-emerald-950'
              }`}
            />
          ))}
        </div>

        {/* Step Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-emerald-200">
                <User className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Identity & Working Style</span>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-emerald-100">
                  How should SAMAY address you?
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  maxLength={120}
                  className="w-full min-h-[44px] rounded-xl samay-card px-3.5 py-2 text-sm text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/40 dark:focus:ring-emerald-400/40"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-emerald-100">
                  Preferred response style
                </label>
                <input
                  value={workingStyle}
                  onChange={(e) => setWorkingStyle(e.target.value)}
                  placeholder="e.g. Direct, concise, code-first, bilingual Nepali/English"
                  maxLength={240}
                  className="w-full min-h-[44px] rounded-xl samay-card px-3.5 py-2 text-sm text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/40 dark:focus:ring-emerald-400/40"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-emerald-200">
                <Cpu className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                <span>AI Operation Mode & Voice Language</span>
              </div>

              <div className="space-y-2">
                {AI_MODES.map((m) => {
                  const active = aiMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAiMode(m.id)}
                      className={`w-full min-h-[56px] text-left rounded-2xl p-3.5 border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                        active
                          ? 'bg-[#0E3A5D]/8 dark:bg-emerald-500/15 border-[#0E3A5D] dark:border-emerald-400'
                          : 'samay-card border-slate-200/75 dark:border-emerald-400/15'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
                          {m.label}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-emerald-200/75">
                          {m.detail}
                        </p>
                      </div>
                      {active && (
                        <Check className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400 shrink-0 mt-0.5" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-emerald-100 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Voice & Conversation Language</span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {LANGUAGES.map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setVoiceLanguage(lang.id)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                        voiceLanguage === lang.id
                          ? 'bg-[#0E3A5D] text-white border-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 dark:border-emerald-400 font-semibold'
                          : 'samay-card text-slate-700 dark:text-emerald-100 border-slate-200/75 dark:border-emerald-400/15'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-emerald-200">
                <Cloud className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Per-User Cloud Sync & Proactive Alerts</span>
              </div>

              <div className="samay-card rounded-2xl p-4 space-y-3 border border-slate-200/75 dark:border-emerald-400/15">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
                      Firebase Cloud Firestore Sync
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-emerald-200/75">
                      Sign in with Google to isolate and sync your projects, chats, memories, reminders, and automations across desktop and mobile.
                    </p>
                  </div>
                  <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                </div>

                {googleAccount.user ? (
                  <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      Signed in as {googleAccount.user.email}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={connectingGoogle}
                    onClick={() => void handleConnectGoogle()}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer"
                  >
                    {connectingGoogle ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Cloud className="w-4 h-4" />
                    )}
                    <span>Sign in with Google for Cloud Sync</span>
                  </button>
                )}
              </div>

              <div className="samay-card rounded-2xl p-4 flex items-center justify-between gap-3 border border-slate-200/75 dark:border-emerald-400/15">
                <div className="space-y-0.5 min-w-0">
                  <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50 flex items-center gap-1.5">
                    <Bell className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400 shrink-0" />
                    <span>Browser Notifications</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-emerald-200/75">
                    Get real alerts when voice reminders or scheduled AI workflows complete.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={notifPermission === 'granted' || notifPermission === 'unsupported'}
                  onClick={() => void handleEnableNotifications()}
                  className={`min-h-[44px] md:min-h-[36px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                    notifPermission === 'granted'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-default'
                      : 'bg-slate-900 dark:bg-emerald-500 text-white dark:text-emerald-950'
                  }`}
                >
                  {notifPermission === 'granted'
                    ? 'Enabled'
                    : notifPermission === 'unsupported'
                    ? 'Unavailable'
                    : 'Enable Alerts'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-between gap-3 shrink-0">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              className="min-h-[44px] md:min-h-[38px] px-4 py-2 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 cursor-pointer"
            >
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSkip}
              className="min-h-[44px] md:min-h-[38px] px-3 py-2 rounded-xl text-xs font-medium text-slate-500 dark:text-emerald-200/70 hover:text-slate-900 dark:hover:text-emerald-50 cursor-pointer"
            >
              Skip for now
            </button>
          )}

          {step < 3 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              className="min-h-[44px] md:min-h-[38px] inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 hover:opacity-95 cursor-pointer"
            >
              <span>Continue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleFinish()}
              className="min-h-[44px] md:min-h-[38px] inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Launch SAMAY</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
