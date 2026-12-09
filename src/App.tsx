import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  BatteryCharging,
  BatteryFull,
  BatteryLow,
  BatteryMedium,
  BatteryWarning,
  BookOpen,
  Bot,
  Brain,
  Clock,
  Cloud,
  FlaskConical,
  FolderKanban,
  Globe,
  Home,
  LayoutGrid,
  MessageSquare,
  PanelRight,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
  UserCircle2,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type { NavSection, SamayState } from '../shared/types';
import { samayApi } from './lib/api';
import {
  hydrateSamayStateFromCloud,
  isOnboardingCompletedLocally,
  subscribeAuthForCloudSync,
  syncSamayStateToCloud,
  useCloudSyncStatus,
} from './lib/firestoreSync';
import { useGoogleAccount } from './lib/googleDrive';
import { getLiveSchedulerEnabled, sendBrowserNotification } from './lib/notifications';
import { startBackgroundSyncWorker, useOfflineSyncStatus } from './lib/offlineSync';
import { formatBatteryDuration, useBatteryStatus } from './lib/useBatteryStatus';
import { CommandPalette } from './components/CommandPalette';
import { ContextSidebar } from './components/ContextSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingCompanionDock } from './components/FloatingCompanionDock';
import { GameModeOverlay } from './components/GameModeOverlay';
import { OnboardingWizard } from './components/OnboardingWizard';
import { PlayfulThemeToggle } from './components/PlayfulThemeToggle';
import { ProfileQuickModal } from './components/ProfileQuickModal';
import { ToastProvider, useToast } from './components/ToastProvider';
import { VoiceCommandsOverlay } from './components/VoiceCommandsOverlay';
import { HomeView } from './views/HomeView';
import { ChatVoiceView } from './views/ChatVoiceView';
import { LiveVoiceView } from './views/LiveVoiceView';

// Route-level code splitting for secondary workspaces (faster initial mobile & desktop boot)
const VibeCodeView = lazy(() =>
  import('./views/VibeCodeView').then((m) => ({ default: m.VibeCodeView }))
);
const CompanionSandboxView = lazy(() =>
  import('./views/CompanionSandboxView').then((m) => ({ default: m.CompanionSandboxView }))
);
const FilesWorkspaceView = lazy(() =>
  import('./views/FilesWorkspaceView').then((m) => ({ default: m.FilesWorkspaceView }))
);
const WebsiteBuilderView = lazy(() =>
  import('./views/WebsiteBuilderView').then((m) => ({ default: m.WebsiteBuilderView }))
);
const AgentsHarnessView = lazy(() =>
  import('./views/AgentsHarnessView').then((m) => ({ default: m.AgentsHarnessView }))
);
const ResearchView = lazy(() =>
  import('./views/ResearchView').then((m) => ({ default: m.ResearchView }))
);
const MemoryGraphView = lazy(() =>
  import('./views/MemoryGraphView').then((m) => ({ default: m.MemoryGraphView }))
);
const SkillsMcpView = lazy(() =>
  import('./views/SkillsMcpView').then((m) => ({ default: m.SkillsMcpView }))
);
const AutomationSecurityView = lazy(() =>
  import('./views/AutomationSecurityView').then((m) => ({ default: m.AutomationSecurityView }))
);
const ProfileView = lazy(() =>
  import('./views/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
);

function WorkspaceLoadingSkeleton() {
  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4 animate-pulse">
      <div className="samay-glass rounded-3xl h-20 w-full" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="samay-glass rounded-2xl h-44" />
        <div className="samay-glass rounded-2xl h-44 md:col-span-2" />
      </div>
      <div className="samay-glass rounded-2xl h-56 w-full" />
    </div>
  );
}

const PRIMARY_NAV: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'live-voice', label: 'Voice & STT', icon: AudioLines },
  { id: 'vibe-code', label: 'Vibe Coding', icon: Terminal },
  { id: 'companion', label: 'Companion', icon: ShieldCheck },
  { id: 'files', label: 'Files', icon: FolderKanban },
  { id: 'website', label: 'My Website', icon: Globe },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'research', label: 'Research', icon: FlaskConical },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'skills', label: 'Skills & MCP', icon: Wrench },
  { id: 'automation', label: 'Automation', icon: Clock },
];

const MOBILE_BOTTOM_TABS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'live-voice', label: 'Voice', icon: AudioLines },
  { id: 'vibe-code', label: 'Code', icon: Terminal },
];

const SECTION_TITLES: Record<NavSection, string> = {
  home: 'Home',
  chat: 'Chat Studio',
  'live-voice': 'Hands-Free Voice',
  'vibe-code': 'Vibe Coding Studio',
  companion: 'Companion Sandbox',
  files: 'Files & Folders',
  website: 'My Website',
  agents: 'Agents & Harness',
  research: 'Research Workbench',
  memory: 'Memory & Knowledge',
  skills: 'Skills & MCP Hub',
  automation: 'Automation & Security',
  profile: 'Profile & Socials',
  settings: 'Settings',
};

function AppShell() {
  const [state, setState] = useState<SamayState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<NavSection>('home');
  const [activeConvId, setActiveConvId] = useState<string>('');
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string>('');
  const [startVoiceOnChat, setStartVoiceOnChat] = useState<boolean>(false);
  const [lastRetrievedMemories, setLastRetrievedMemories] = useState<string[]>([]);
  const [showContextPanel, setShowContextPanel] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(false);
  const [voiceGuideOpen, setVoiceGuideOpen] = useState<boolean>(false);
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const [pendingVoiceCommand, setPendingVoiceCommand] = useState<string>('');
  const [cameraTrigger, setCameraTrigger] = useState<{ open: boolean; autoCapture: boolean }>({
    open: false,
    autoCapture: false,
  });
  const syncStatus = useOfflineSyncStatus();
  const cloudSync = useCloudSyncStatus();
  const battery = useBatteryStatus();
  const googleAccount = useGoogleAccount();
  const { notify } = useToast();

  const stateRef = useRef<SamayState | null>(null);
  const hydratedUidRef = useRef<string | null>(null);
  const schedulerRunningRef = useRef<boolean>(false);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Start background offline sync Web Worker
  useEffect(() => {
    return startBackgroundSyncWorker((syncedState) => {
      setState(syncedState);
    });
  }, []);

  // Hydrate persistent state + silent daily free-model update check (once per 24h)
  useEffect(() => {
    samayApi
      .getState()
      .then((data) => {
        setState(data);
        setActiveConvId(data.conversations[0]?.id ?? '');
        if (!isOnboardingCompletedLocally()) {
          window.setTimeout(() => setOnboardingOpen(true), 600);
        }
        const lastCheck = data.updateState?.lastCheckedAt
          ? new Date(data.updateState.lastCheckedAt).getTime()
          : 0;
        if (!lastCheck || Date.now() - lastCheck > 24 * 60 * 60 * 1000) {
          void samayApi
            .checkDailyUpdates(false)
            .then(({ state: synced }) => setState(synced))
            .catch(() => {});
        }
      })
      .catch((err) => {
        setLoadError(err instanceof Error ? err.message : 'Unable to load SAMAY workspace.');
      });
  }, []);

  // Per-User Cloud Firestore hydration on verified Google sign-in
  useEffect(() => {
    return subscribeAuthForCloudSync((user) => {
      if (!user || !user.emailVerified) {
        hydratedUidRef.current = null;
        return;
      }
      if (hydratedUidRef.current === user.uid || !stateRef.current) return;
      hydratedUidRef.current = user.uid;
      void hydrateSamayStateFromCloud(stateRef.current).then(({ state: merged, hadCloudData }) => {
        setState(merged);
        if (hadCloudData) {
          notify({
            tone: 'success',
            title: 'Cloud Workspace Restored',
            description: `Synced your isolated data for ${user.email || 'your Google account'}.`,
          });
        }
      });
    });
  }, [notify]);

  // Also hydrate once initial state finishes loading if user was already signed in
  useEffect(() => {
    const user = googleAccount.user;
    if (!state || !user || !user.emailVerified) return;
    if (hydratedUidRef.current === user.uid) return;
    hydratedUidRef.current = user.uid;
    void hydrateSamayStateFromCloud(state).then(({ state: merged }) => {
      setState(merged);
    });
  }, [state, googleAccount.user]);

  // Debounced per-user Cloud Firestore auto-sync (2.2s quiet period, fingerprint-guarded)
  useEffect(() => {
    if (!state || !googleAccount.user || !googleAccount.user.emailVerified) return;
    const timer = window.setTimeout(() => {
      void syncSamayStateToCloud(state);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [state, googleAccount.user]);

  // Background Live Automation Scheduler (executes due enabled workflows when toggled On)
  useEffect(() => {
    const tickScheduler = async () => {
      if (!getLiveSchedulerEnabled() || schedulerRunningRef.current) return;
      const current = stateRef.current;
      if (!current) return;
      const now = Date.now();
      const dueJob = current.automations.find((job) => {
        if (!job.enabled) return false;
        const intervalMs = Math.max(5, job.intervalMinutes ?? 60) * 60_000;
        const lastMs = job.lastRunAt ? new Date(job.lastRunAt).getTime() : 0;
        return now - lastMs >= intervalMs;
      });
      if (!dueJob) return;
      schedulerRunningRef.current = true;
      try {
        const { state: next } = await samayApi.runAutomation(dueJob.id);
        setState(next);
        notify({
          tone: 'success',
          title: `Scheduled Workflow Ran: ${dueJob.name}`,
          description: 'Output saved to Automation & Security.',
        });
        sendBrowserNotification(`SAMAY Scheduled Workflow: ${dueJob.name}`, {
          body: 'Completed automatically in the background.',
          tag: `auto-sched-${dueJob.id}`,
        });
      } catch {
        // fail silently on background tick
      } finally {
        schedulerRunningRef.current = false;
      }
    };

    const id = window.setInterval(() => {
      void tickScheduler();
    }, 60_000);
    return () => window.clearInterval(id);
  }, [notify]);

  // Sync Tailwind dark class & active AI Operation Mode runtime config
  useEffect(() => {
    if (!state) return;
    const isDark = state.settings.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    samayApi.setAiRuntimeConfig(
      state.settings.aiOperationMode || 'cloud-first',
      state.settings.localModelId
    );
  }, [state]);

  // Global keyboard shortcuts: Cmd/Ctrl+K for Command Palette, '?' for Voice Commands Cheat Sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      if (!isEditable && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '?') {
        e.preventDefault();
        setVoiceGuideOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleToggleTheme = async () => {
    if (!state) return;
    const nextTheme = state.settings.theme === 'dark' ? 'light' : 'dark';
    setState({ ...state, settings: { ...state.settings, theme: nextTheme } });
    try {
      const { state: persisted } = await samayApi.updateSettings({ theme: nextTheme });
      setState(persisted);
    } catch {
      // keep local optimistic theme
    }
  };

  const handleToggleStealthMode = async () => {
    if (!state) return;
    const nextVal = !state.privacyConsent.stealthGameMode;
    try {
      const { state: next } = await samayApi.updatePrivacyConsent({ stealthGameMode: nextVal });
      setState(next);
    } catch {
      // ignore
    }
  };

  const handleTriggerCamera = (autoCapture: boolean) => {
    setCameraTrigger({ open: true, autoCapture });
    setSection('companion');
  };

  const handleSelectProject = async (projectId: string) => {
    if (!state) return;
    const { state: next } = await samayApi.setActiveProject(projectId || null);
    setState(next);
  };

  const handleCreateProject = async (name: string, goal: string) => {
    const { state: next } = await samayApi.createProject(name, goal);
    setState(next);
  };

  const handleStartChatWithPrompt = (prompt: string, voiceMode = false) => {
    setPendingChatPrompt(prompt);
    setStartVoiceOnChat(voiceMode);
    setSection('chat');
  };

  const handleTryVoiceCommand = (phrase: string) => {
    setPendingVoiceCommand(phrase);
    setSection('live-voice');
  };

  const handleCreateConversationAndOpen = async () => {
    try {
      const { conversation, state: next } = await samayApi.createConversation('New Conversation');
      setState(next);
      setActiveConvId(conversation.id);
      setSection('chat');
    } catch {
      setSection('chat');
    }
  };

  if (loadError) {
    return (
      <div className="min-h-screen samay-canvas flex items-center justify-center p-6">
        <div className="max-w-md w-full samay-glass rounded-2xl p-6 space-y-3">
          <h1 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
            Could not initialize SAMAY
          </h1>
          <p className="text-sm text-slate-600 dark:text-emerald-200/75">{loadError}</p>
          <button
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="min-h-screen samay-canvas flex items-center justify-center">
        <div className="samay-glass rounded-2xl px-5 py-3 text-xs font-medium text-slate-700 dark:text-emerald-100">
          Loading SAMAY workspace...
        </div>
      </div>
    );
  }

  const activeProject = state.projects.find((p) => p.id === state.activeProjectId);
  const pendingApprovalCount = state.approvals.filter((a) => a.status === 'pending').length;
  const activeReminderCount = (state.reminders ?? []).filter((r) => !r.completed).length;
  const profile = state.settings.userProfile;
  const userAvatar =
    profile.avatarUrl ||
    googleAccount.user?.photoURL ||
    '/src/assets/images/avatar_samay_user_1795820807727.jpg';

  const isMoreSectionActive = !MOBILE_BOTTOM_TABS.some((tab) => tab.id === section);

  const mobileSidebarContent = (
    <div className="flex flex-col h-full samay-safe-drawer">
      <div className="flex items-center justify-between px-4 min-h-[52px] border-b border-slate-200/70 dark:border-emerald-400/15 shrink-0">
        <button
          type="button"
          onClick={() => {
            setSection('home');
            setMobileNavOpen(false);
          }}
          className="flex items-center gap-2.5 min-h-[44px] font-display text-sm font-bold tracking-tight text-slate-900 dark:text-emerald-50 cursor-pointer"
        >
          <span className="w-8 h-8 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center">
            <Sparkles className="w-4 h-4" />
          </span>
          <span>SAMAY</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center text-slate-500 dark:text-emerald-200 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav
        className="flex-1 overflow-y-auto px-3 py-3 space-y-1"
        aria-label="All Workspaces Navigation"
      >
        {[
          ...PRIMARY_NAV,
          { id: 'profile' as NavSection, label: 'Profile & Socials', icon: UserCircle2 },
          { id: 'settings' as NavSection, label: 'Settings', icon: Settings },
        ].map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 font-semibold'
                  : 'text-slate-700 dark:text-emerald-100/85 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'automation' && pendingApprovalCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-amber-600 dark:text-amber-300 font-semibold">
                  {pendingApprovalCount}
                </span>
              )}
              {item.id === 'companion' && activeReminderCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-emerald-600 dark:text-emerald-300 font-semibold">
                  {activeReminderCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Safe-Bottom Voice Commands Guide Trigger inside Drawer */}
      <div className="px-3 pt-2.5 border-t border-slate-200/70 dark:border-emerald-400/15 shrink-0">
        <button
          type="button"
          onClick={() => {
            setMobileNavOpen(false);
            setVoiceGuideOpen(true);
          }}
          className="w-full min-h-[46px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-900/[0.04] dark:bg-emerald-500/12 text-slate-800 dark:text-emerald-100 text-xs font-semibold hover:bg-slate-900/[0.08] dark:hover:bg-emerald-500/20 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400 shrink-0" />
            <span>Voice Commands Cheat Sheet</span>
          </span>
          <span className="font-mono text-[11px] opacity-65">?</span>
        </button>
      </div>
    </div>
  );

  if (state.privacyConsent.stealthGameMode) {
    return (
      <GameModeOverlay
        state={state}
        onStateChange={setState}
        onRestoreFullView={() => void handleToggleStealthMode()}
      />
    );
  }

  return (
    <div className="h-[100dvh] w-screen overflow-hidden flex flex-col samay-canvas text-slate-900 dark:text-emerald-50">
      {/* Minimal Safe-Area Top Header — Clears Status Bar, Notch & Dynamic Island */}
      <header className="shrink-0 samay-header-safe pb-2 flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-emerald-400/15 bg-white/80 dark:bg-[#051811]/82 backdrop-blur-xl z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSection('home')}
            className="flex items-center gap-2 min-h-[44px] md:min-h-[34px] px-1 -ml-1 rounded-xl shrink-0 group cursor-pointer"
          >
            <span className="w-8 h-8 md:w-7 md:h-7 rounded-xl md:rounded-lg bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shadow-xs">
              <Sparkles className="w-4 h-4 md:w-3.5 md:h-3.5" />
            </span>
            <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-emerald-50 whitespace-nowrap">
              SAMAY
            </span>
          </button>

          <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500 dark:text-emerald-200/70 pl-2.5 ml-0.5 border-l border-slate-200 dark:border-emerald-400/20 min-w-0">
            <span className="font-medium text-slate-800 dark:text-emerald-100 truncate">
              {SECTION_TITLES[section]}
            </span>
            {activeProject && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[140px] opacity-75">{activeProject.name}</span>
              </>
            )}
          </div>
        </div>

        {/* Right Header Actions — All >=44px Mobile Touch Targets Inside Safe Area */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Cloud Firestore sync status indicator when signed in */}
          {cloudSync.userId && syncStatus.isOnline && (
            <button
              type="button"
              onClick={() => setSection('settings')}
              title={
                cloudSync.status === 'syncing'
                  ? 'Syncing workspace to Cloud Firestore...'
                  : cloudSync.status === 'synced'
                  ? `Cloud Synced (${cloudSync.userEmail || 'Google Account'})`
                  : cloudSync.errorMessage || 'Cloud Firestore Sync'
              }
              aria-label="Cloud Firestore sync status"
              className={`hidden sm:inline-flex w-8 h-8 rounded-lg items-center justify-center border transition-colors cursor-pointer ${
                cloudSync.status === 'error'
                  ? 'border-rose-400/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                  : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {cloudSync.status === 'syncing' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Cloud className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {/* Connectivity indicator only when offline or syncing */}
          {(!syncStatus.isOnline || syncStatus.isSyncing) && (
            <button
              type="button"
              onClick={() => setSection('settings')}
              title={
                syncStatus.isSyncing
                  ? 'Synchronizing offline queue...'
                  : `Offline (${syncStatus.pendingActions.length} queued)`
              }
              aria-label={syncStatus.isSyncing ? 'Syncing' : 'Offline mode'}
              className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] md:w-8 md:h-8 rounded-xl md:rounded-lg flex items-center justify-center border border-amber-400/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 cursor-pointer"
            >
              {syncStatus.isSyncing ? (
                <RefreshCw className="w-4 h-4 md:w-3.5 md:h-3.5 animate-spin" />
              ) : (
                <WifiOff className="w-4 h-4 md:w-3.5 md:h-3.5" />
              )}
            </button>
          )}

          {/* Clean unboxed Battery Status telemetry readout on tablet/desktop */}
          {battery.supported && battery.level !== null && (
            <button
              type="button"
              onClick={() => setSection('settings')}
              title={`${battery.level}% ${
                battery.charging
                  ? `Charging${
                      formatBatteryDuration(battery.chargingTime)
                        ? ` (${formatBatteryDuration(battery.chargingTime)} to full)`
                        : ''
                    }`
                  : `On Battery${
                      formatBatteryDuration(battery.dischargingTime)
                        ? ` (${formatBatteryDuration(battery.dischargingTime)} left)`
                        : ''
                    }`
              } — ${battery.advisoryLabel}`}
              aria-label={`Device battery ${battery.level}%${battery.charging ? ', charging' : ''}`}
              className={`hidden md:inline-flex items-center gap-1 px-2 h-8 rounded-lg text-[11px] font-mono font-medium tabular-nums cursor-pointer hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 transition-colors ${
                battery.charging
                  ? 'text-emerald-700 dark:text-emerald-300'
                  : battery.level <= 20
                  ? 'text-rose-600 dark:text-rose-300'
                  : 'text-slate-600 dark:text-emerald-200/80'
              }`}
            >
              {battery.charging ? (
                <BatteryCharging className="w-3.5 h-3.5" />
              ) : battery.level <= 15 ? (
                <BatteryWarning className="w-3.5 h-3.5" />
              ) : battery.level <= 35 ? (
                <BatteryLow className="w-3.5 h-3.5" />
              ) : battery.level <= 75 ? (
                <BatteryMedium className="w-3.5 h-3.5" />
              ) : (
                <BatteryFull className="w-3.5 h-3.5" />
              )}
              <span>{battery.level}%</span>
            </button>
          )}

          {/* Voice Commands Cheat Sheet Trigger */}
          <button
            type="button"
            onClick={() => setVoiceGuideOpen(true)}
            title="Voice Commands Cheat Sheet (?)"
            aria-label="Open voice commands cheat sheet"
            className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] md:w-8 md:h-8 rounded-xl md:rounded-lg flex items-center justify-center border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-600 dark:text-emerald-200 hover:bg-slate-100 dark:hover:bg-emerald-500/15 hover:text-slate-950 dark:hover:text-emerald-50 transition-colors cursor-pointer"
          >
            <BookOpen className="w-[18px] h-[18px] md:w-4 md:h-4" />
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Search & Commands (⌘K)"
            aria-label="Open command search"
            className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] md:w-8 md:h-8 rounded-xl md:rounded-lg flex items-center justify-center border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-600 dark:text-emerald-200 hover:bg-slate-100 dark:hover:bg-emerald-500/15 hover:text-slate-950 dark:hover:text-emerald-50 transition-colors cursor-pointer"
          >
            <Search className="w-[18px] h-[18px] md:w-4 md:h-4" />
          </button>

          <PlayfulThemeToggle
            theme={state.settings.theme}
            onToggle={() => void handleToggleTheme()}
          />

          {(section === 'home' || section === 'chat') && (
            <button
              type="button"
              onClick={() => setShowContextPanel((v) => !v)}
              aria-label="Toggle context assembly panel"
              title="Toggle Context Panel"
              className={`hidden xl:inline-flex w-8 h-8 rounded-lg items-center justify-center border transition-colors cursor-pointer ${
                showContextPanel
                  ? 'bg-[#0E3A5D] text-white border-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 dark:border-emerald-400'
                  : 'border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-600 dark:text-emerald-200'
              }`}
            >
              <PanelRight className="w-4 h-4" />
            </button>
          )}

          {/* Profile Trigger — 44px Safe Touch Target on Mobile */}
          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            aria-label="Open profile and account screen"
            className="flex items-center justify-center sm:justify-start gap-2 min-w-[44px] min-h-[44px] sm:min-w-0 md:min-h-[34px] sm:pl-1.5 sm:pr-2.5 md:h-8 rounded-xl md:rounded-lg border border-slate-200/80 dark:border-emerald-400/20 bg-white/85 dark:bg-[#071F17]/85 hover:border-slate-300 dark:hover:border-emerald-400/40 transition-colors cursor-pointer shrink-0"
          >
            <img
              src={userAvatar}
              alt={profile.name}
              referrerPolicy="no-referrer"
              className="w-7 h-7 md:w-6 md:h-6 rounded-lg md:rounded-md object-cover shrink-0"
            />
            <span className="hidden sm:inline text-xs font-medium text-slate-800 dark:text-emerald-100 truncate max-w-[96px]">
              {profile.name}
            </span>
          </button>
        </div>
      </header>

      {/* Workspace Body: Compact Left Icon Rail (md+) + Main Viewport + Optional Context Sidebar */}
      <div className="flex-1 flex min-h-0 overflow-hidden samay-safe-x px-1.5 py-1.5 sm:px-2.5 sm:py-2.5 gap-2.5">
        {/* Compact Desktop Floating Left Icon Rail */}
        <aside className="hidden md:flex w-14 shrink-0 flex-col items-center justify-between py-2.5 samay-glass rounded-2xl overflow-y-auto">
          <nav className="flex flex-col items-center gap-1" aria-label="Primary Navigation">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-md'
                      : 'text-slate-600 dark:text-emerald-100/70 hover:bg-slate-900/6 dark:hover:bg-emerald-400/12 hover:text-slate-950 dark:hover:text-emerald-50'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  {item.id === 'automation' && pendingApprovalCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-mono font-bold tabular-nums flex items-center justify-center">
                      {pendingApprovalCount}
                    </span>
                  )}
                  {item.id === 'companion' && activeReminderCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-emerald-500 text-emerald-950 text-[9px] font-mono font-bold tabular-nums flex items-center justify-center">
                      {activeReminderCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex flex-col items-center gap-1.5 pt-2 border-t border-slate-200/70 dark:border-emerald-400/15">
            <button
              type="button"
              onClick={() => setVoiceGuideOpen(true)}
              title="Voice Commands Cheat Sheet (?)"
              aria-label="Voice Commands Cheat Sheet"
              className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-600 dark:text-emerald-100/70 hover:bg-slate-900/6 dark:hover:bg-emerald-400/12 hover:text-slate-950 dark:hover:text-emerald-50 transition-all cursor-pointer"
            >
              <BookOpen className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => setSection('settings')}
              title="Settings"
              aria-label="Settings"
              className={`w-10 h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                section === 'settings'
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-sm'
                  : 'text-slate-600 dark:text-emerald-100/70 hover:bg-slate-900/6 dark:hover:bg-emerald-400/12'
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => setSection('profile')}
              title="Profile & Social Accounts"
              aria-label="Profile & Social Accounts"
              className={`w-9 h-9 rounded-full overflow-hidden border-2 transition-transform hover:scale-105 cursor-pointer ${
                section === 'profile'
                  ? 'border-[#0E3A5D] dark:border-emerald-400'
                  : 'border-white/90 dark:border-emerald-400/30'
              }`}
            >
              <img
                src={userAvatar}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </button>
          </div>
        </aside>

        {/* Safe-Area Mobile Navigation Drawer */}
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-50 md:hidden flex bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          >
            <aside
              className="w-76 max-w-[84vw] h-full samay-glass rounded-r-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              {mobileSidebarContent}
            </aside>
          </div>
        )}

        {/* Main Content Viewport with Per-View Error Recovery & Lazy Suspense */}
        <main
          className={`flex-1 min-w-0 rounded-2xl ${
            section === 'chat' || section === 'files'
              ? 'h-full overflow-hidden'
              : 'overflow-y-auto'
          }`}
        >
          <ErrorBoundary
            key={section}
            sectionLabel={SECTION_TITLES[section]}
            onGoHome={() => setSection('home')}
          >
            <Suspense fallback={<WorkspaceLoadingSkeleton />}>
              {section === 'home' && (
                <HomeView
                  state={state}
                  onStateChange={setState}
                  onStartChatWithPrompt={handleStartChatWithPrompt}
                  onNavigate={setSection}
                  onSelectProject={(id) => void handleSelectProject(id)}
                  onCreateProject={handleCreateProject}
                  onOpenConversation={(convId) => {
                    setActiveConvId(convId);
                    setSection('chat');
                  }}
                  onNewChat={() => void handleCreateConversationAndOpen()}
                />
              )}

              {section === 'chat' && (
                <ChatVoiceView
                  state={state}
                  activeConversationId={activeConvId}
                  initialDraftPrompt={pendingChatPrompt}
                  startVoiceImmediately={startVoiceOnChat}
                  onConsumeInitialDraft={() => {
                    setPendingChatPrompt('');
                    setStartVoiceOnChat(false);
                  }}
                  onSelectConversation={setActiveConvId}
                  onStateChange={setState}
                  onMemoriesRetrieved={setLastRetrievedMemories}
                  onOpenLiveVoice={() => setSection('live-voice')}
                />
              )}

              {section === 'live-voice' && (
                <LiveVoiceView
                  state={state}
                  onStateChange={setState}
                  onNavigate={setSection}
                  onTriggerCamera={handleTriggerCamera}
                  onToggleTheme={() => void handleToggleTheme()}
                  onToggleStealth={() => void handleToggleStealthMode()}
                  onOpenVoiceGuide={() => setVoiceGuideOpen(true)}
                  pendingVoiceCommand={pendingVoiceCommand}
                  onConsumePendingVoiceCommand={() => setPendingVoiceCommand('')}
                />
              )}

              {section === 'vibe-code' && (
                <VibeCodeView
                  state={state}
                  onStateChange={setState}
                  onNavigate={setSection}
                />
              )}

              {section === 'companion' && (
                <CompanionSandboxView
                  state={state}
                  onStateChange={setState}
                  autoOpenCamera={cameraTrigger.open}
                  autoCapturePhoto={cameraTrigger.autoCapture}
                  onConsumeCameraTrigger={() => setCameraTrigger({ open: false, autoCapture: false })}
                />
              )}

              {section === 'files' && (
                <FilesWorkspaceView
                  state={state}
                  onStateChange={setState}
                  onAskSamayAboutFile={(prompt) => handleStartChatWithPrompt(prompt, false)}
                  onOpenWebsiteStudio={() => setSection('website')}
                />
              )}

              {section === 'website' && (
                <WebsiteBuilderView state={state} onStateChange={setState} />
              )}

              {section === 'agents' && (
                <AgentsHarnessView state={state} onStateChange={setState} />
              )}

              {section === 'research' && (
                <ResearchView state={state} onStateChange={setState} />
              )}

              {section === 'memory' && (
                <MemoryGraphView state={state} onStateChange={setState} />
              )}

              {section === 'skills' && (
                <SkillsMcpView state={state} onStateChange={setState} />
              )}

              {section === 'automation' && (
                <AutomationSecurityView state={state} onStateChange={setState} />
              )}

              {section === 'profile' && (
                <ProfileView state={state} onStateChange={setState} />
              )}

              {section === 'settings' && (
                <SettingsView
                  state={state}
                  onStateChange={setState}
                  onNavigate={setSection}
                  onOpenOnboarding={() => setOnboardingOpen(true)}
                />
              )}
            </Suspense>
          </ErrorBoundary>
        </main>

        {showContextPanel && (section === 'home' || section === 'chat') && (
          <div className="hidden xl:block h-full">
            <ContextSidebar
              state={state}
              lastRetrievedMemories={lastRetrievedMemories}
              onSelectProject={(id) => void handleSelectProject(id)}
              onNavigate={setSection}
              onClose={() => setShowContextPanel(false)}
            />
          </div>
        )}
      </div>

      {/* Mobile Thumb-Zone Bottom Navigation — Strictly Above Home Indicator Safe Area */}
      <nav
        aria-label="Mobile Primary Navigation"
        className="md:hidden shrink-0 samay-bottom-nav-safe pt-1.5 border-t border-slate-200/75 dark:border-emerald-400/15 bg-white/88 dark:bg-[#051811]/90 backdrop-blur-xl z-20"
      >
        <div className="grid grid-cols-5 gap-1">
          {MOBILE_BOTTOM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0E3A5D]/10 dark:bg-emerald-500/18 text-[#0E3A5D] dark:text-emerald-300 font-semibold'
                    : 'text-slate-600 dark:text-emerald-100/70 hover:text-slate-950 dark:hover:text-emerald-50'
                }`}
              >
                <Icon className="w-[19px] h-[19px] shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open all workspaces menu"
            aria-expanded={mobileNavOpen}
            className={`relative min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
              isMoreSectionActive || mobileNavOpen
                ? 'bg-[#0E3A5D]/10 dark:bg-emerald-500/18 text-[#0E3A5D] dark:text-emerald-300 font-semibold'
                : 'text-slate-600 dark:text-emerald-100/70 hover:text-slate-950 dark:hover:text-emerald-50'
            }`}
          >
            <LayoutGrid className="w-[19px] h-[19px] shrink-0" />
            <span>More</span>
            {pendingApprovalCount > 0 && (
              <span className="absolute top-1.5 right-3 w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-mono font-bold tabular-nums flex items-center justify-center">
                {pendingApprovalCount}
              </span>
            )}
          </button>
        </div>
      </nav>

      {/* Side-Edge Hideable SAMAY Companion Dock */}
      <FloatingCompanionDock
        state={state}
        onStateChange={setState}
        onNavigate={setSection}
        onTriggerCamera={handleTriggerCamera}
        onOpenVoiceGuide={() => setVoiceGuideOpen(true)}
      />

      {/* Profile & Google Account Modal Screen */}
      <ProfileQuickModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        state={state}
        onStateChange={setState}
        onNavigate={setSection}
        onToggleStealth={() => void handleToggleStealthMode()}
      />

      {/* Global Searchable Voice Commands Cheat Sheet Modal */}
      <VoiceCommandsOverlay
        open={voiceGuideOpen}
        onClose={() => setVoiceGuideOpen(false)}
        onTryCommand={handleTryVoiceCommand}
      />

      {/* First-Run / Re-openable Onboarding Setup Wizard */}
      <OnboardingWizard
        open={onboardingOpen}
        state={state}
        onStateChange={setState}
        onClose={() => setOnboardingOpen(false)}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        state={state}
        onNavigate={setSection}
        onQuickPrompt={(p) => handleStartChatWithPrompt(p, false)}
        onToggleTheme={() => void handleToggleTheme()}
        onOpenVoiceGuide={() => setVoiceGuideOpen(true)}
      />
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

export default App;
