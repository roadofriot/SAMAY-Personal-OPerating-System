import { useEffect, useState } from 'react';
import {
  AudioLines,
  Bot,
  Brain,
  Clock,
  FlaskConical,
  FolderKanban,
  Gamepad2,
  Globe,
  Home,
  Menu,
  MessageSquare,
  PanelRight,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
  UserCircle2,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type { NavSection, SamayState } from '../shared/types';
import { samayApi } from './lib/api';
import { startBackgroundSyncWorker, useOfflineSyncStatus } from './lib/offlineSync';
import { CommandPalette } from './components/CommandPalette';
import { ContextSidebar } from './components/ContextSidebar';
import { FloatingCompanionDock } from './components/FloatingCompanionDock';
import { GameModeOverlay } from './components/GameModeOverlay';
import { PlayfulThemeToggle } from './components/PlayfulThemeToggle';
import { PWAInstallButton } from './components/PWAInstallButton';
import { HomeView } from './views/HomeView';
import { ChatVoiceView } from './views/ChatVoiceView';
import { LiveVoiceView } from './views/LiveVoiceView';
import { VibeCodeView } from './views/VibeCodeView';
import { CompanionSandboxView } from './views/CompanionSandboxView';
import { FilesWorkspaceView } from './views/FilesWorkspaceView';
import { WebsiteBuilderView } from './views/WebsiteBuilderView';
import { AgentsHarnessView } from './views/AgentsHarnessView';
import { ResearchView } from './views/ResearchView';
import { MemoryGraphView } from './views/MemoryGraphView';
import { SkillsMcpView } from './views/SkillsMcpView';
import { AutomationSecurityView } from './views/AutomationSecurityView';
import { ProfileView } from './views/ProfileView';
import { SettingsView } from './views/SettingsView';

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

export function App() {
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
  const [cameraTrigger, setCameraTrigger] = useState<{ open: boolean; autoCapture: boolean }>({
    open: false,
    autoCapture: false,
  });
  const syncStatus = useOfflineSyncStatus();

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

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    if (!state) return;
    const isDark = state.settings.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
  }, [state]);

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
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
    profile.avatarUrl || '/src/assets/images/avatar_samay_user_1795820807727.jpg';

  const mobileSidebarContent = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 h-13 border-b border-slate-200/70 dark:border-emerald-400/15 shrink-0">
        <button
          onClick={() => {
            setSection('home');
            setMobileNavOpen(false);
          }}
          className="flex items-center gap-2 font-display text-sm font-bold tracking-tight text-slate-900 dark:text-emerald-50"
        >
          <span className="w-7 h-7 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center">
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <span>SAMAY</span>
        </button>
        <button
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation menu"
          className="p-1 text-slate-500 dark:text-emerald-200"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5" aria-label="Mobile Navigation">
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
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 font-semibold'
                  : 'text-slate-700 dark:text-emerald-100/80 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'automation' && pendingApprovalCount > 0 && (
                <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
                  {pendingApprovalCount}
                </span>
              )}
              {item.id === 'companion' && activeReminderCount > 0 && (
                <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                  {activeReminderCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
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
    <div className="h-screen w-screen overflow-hidden flex flex-col samay-canvas text-slate-900 dark:text-emerald-50">
      {/* Compact Modern Top Header */}
      <header className="h-13 shrink-0 px-2.5 sm:px-4 flex items-center justify-between gap-2 border-b border-white/70 dark:border-emerald-400/15 bg-white/70 dark:bg-[#051811]/70 backdrop-blur-xl z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="md:hidden p-1.5 rounded-xl samay-card text-slate-700 dark:text-emerald-100"
          >
            <Menu className="w-4 h-4" />
          </button>

          <button
            onClick={() => setSection('home')}
            className="flex items-center gap-2 shrink-0 group cursor-pointer"
          >
            <span className="w-7 h-7 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
              <Sparkles className="w-3.5 h-3.5" />
            </span>
            <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-emerald-50">
              SAMAY
            </span>
          </button>

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-emerald-200/70 pl-2 ml-0.5 border-l border-slate-300/60 dark:border-emerald-400/20 min-w-0">
            <span className="truncate max-w-[130px]">
              {activeProject ? activeProject.name : 'Workspace'}
            </span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-800 dark:text-emerald-100 whitespace-nowrap">
              {SECTION_TITLES[section]}
            </span>
          </div>
        </div>

        {/* Compact Right Controls: Sync Indicator + Install PWA + Search + Stealth Game Mode + Theme + Context + Profile */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (syncStatus.pendingActions.length > 0 && syncStatus.isOnline) {
                syncStatus.triggerSyncNow();
              } else {
                setSection('settings');
              }
            }}
            title={
              syncStatus.isSyncing
                ? 'Synchronizing offline queue...'
                : !syncStatus.isOnline
                ? `Offline Mode (${syncStatus.pendingActions.length} queued)`
                : syncStatus.pendingActions.length > 0
                ? `${syncStatus.pendingActions.length} action(s) pending sync — click to sync now`
                : 'Online & Synced (click to view AI & Sync Dashboard)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              syncStatus.isSyncing
                ? 'bg-sky-500/15 border-sky-400/35 text-sky-700 dark:text-sky-300'
                : !syncStatus.isOnline
                ? 'bg-amber-500/15 border-amber-500/35 text-amber-800 dark:text-amber-300'
                : syncStatus.pendingActions.length > 0
                ? 'bg-amber-500/12 border-amber-400/35 text-amber-700 dark:text-amber-300'
                : 'samay-card border-transparent text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {syncStatus.isSyncing ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : syncStatus.isOnline ? (
              <Wifi className="w-3 h-3" />
            ) : (
              <WifiOff className="w-3 h-3" />
            )}
            <span className="hidden lg:inline">
              {syncStatus.isSyncing
                ? 'Syncing...'
                : !syncStatus.isOnline
                ? `Offline${syncStatus.pendingActions.length > 0 ? ` · ${syncStatus.pendingActions.length}` : ''}`
                : syncStatus.pendingActions.length > 0
                ? `Sync ${syncStatus.pendingActions.length}`
                : 'Synced'}
            </span>
          </button>

          <PWAInstallButton compact />

          <button
            onClick={() => setPaletteOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full samay-card text-[11px] text-slate-600 dark:text-emerald-100/80 hover:text-slate-950 dark:hover:text-emerald-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-3 h-3" />
            <span className="hidden md:inline">Search</span>
            <kbd className="font-mono text-[9px] opacity-65">⌘K</kbd>
          </button>

          <button
            type="button"
            onClick={() => void handleToggleStealthMode()}
            title={
              state.privacyConsent.stealthGameMode
                ? 'Stealth / Game Mode ON (double-tap corner dot for mini-popup)'
                : 'Enable Stealth / Game Mode'
            }
            aria-label="Toggle Stealth Game Mode"
            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
              state.privacyConsent.stealthGameMode
                ? 'bg-emerald-500 text-emerald-950 shadow-sm'
                : 'samay-card text-slate-600 dark:text-emerald-200'
            }`}
          >
            <Gamepad2 className="w-3.5 h-3.5" />
          </button>

          <PlayfulThemeToggle
            theme={state.settings.theme}
            onToggle={() => void handleToggleTheme()}
          />

          {(section === 'home' || section === 'chat') && (
            <button
              onClick={() => setShowContextPanel((v) => !v)}
              aria-label="Toggle context assembly panel"
              title="Toggle Context Assembly"
              className={`hidden xl:inline-flex p-1.5 rounded-full transition-colors cursor-pointer ${
                showContextPanel
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                  : 'samay-card text-slate-600 dark:text-emerald-200'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setSection('profile')}
            className={`flex items-center gap-2 pl-1 pr-2.5 py-0.5 rounded-full transition-all cursor-pointer shrink-0 ${
              section === 'profile'
                ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-sm'
                : 'samay-card hover:border-sky-300 dark:hover:border-emerald-400/40'
            }`}
          >
            <img
              src={userAvatar}
              alt={profile.name}
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-full object-cover border border-white/80 dark:border-emerald-300/40 shrink-0"
            />
            <span className="hidden sm:inline text-[11px] font-semibold truncate max-w-[100px]">
              {profile.name}
            </span>
          </button>
        </div>
      </header>

      {/* Workspace Body: Compact Left Icon Rail + Main Viewport + Optional Context Sidebar */}
      <div className="flex-1 flex min-h-0 overflow-hidden p-1.5 sm:p-2.5 gap-2.5">
        {/* Compact Desktop Floating Left Icon Rail */}
        <aside className="hidden md:flex w-13 shrink-0 flex-col items-center justify-between py-2 samay-glass rounded-2xl overflow-y-auto">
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
                  className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-md'
                      : 'text-slate-600 dark:text-emerald-100/70 hover:bg-slate-900/6 dark:hover:bg-emerald-400/12 hover:text-slate-950 dark:hover:text-emerald-50'
                  }`}
                >
                  <Icon className="w-[17px] h-[17px]" />
                  {item.id === 'automation' && pendingApprovalCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-amber-500 text-white text-[8px] font-mono font-bold flex items-center justify-center">
                      {pendingApprovalCount}
                    </span>
                  )}
                  {item.id === 'companion' && activeReminderCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 text-emerald-950 text-[8px] font-mono font-bold flex items-center justify-center">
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
              onClick={() => setSection('settings')}
              title="Settings"
              aria-label="Settings"
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                section === 'settings'
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-sm'
                  : 'text-slate-600 dark:text-emerald-100/70 hover:bg-slate-900/6 dark:hover:bg-emerald-400/12'
              }`}
            >
              <Settings className="w-[17px] h-[17px]" />
            </button>

            <button
              type="button"
              onClick={() => setSection('profile')}
              title="Profile & Social Accounts"
              aria-label="Profile & Social Accounts"
              className={`w-8 h-8 rounded-full overflow-hidden border-2 transition-transform hover:scale-105 cursor-pointer ${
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

        {/* Mobile Navigation Drawer */}
        {mobileNavOpen && (
          <div
            className="fixed inset-0 z-50 md:hidden flex bg-black/45 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          >
            <aside
              className="w-68 max-w-[80vw] h-full samay-glass rounded-r-3xl"
              onClick={(e) => e.stopPropagation()}
            >
              {mobileSidebarContent}
            </aside>
          </div>
        )}

        {/* Main Content Viewport */}
        <main
          className={`flex-1 min-w-0 rounded-2xl ${
            section === 'chat' || section === 'files'
              ? 'h-full overflow-hidden'
              : 'overflow-y-auto'
          }`}
        >
          {section === 'home' && (
            <HomeView
              state={state}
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
            <SettingsView state={state} onStateChange={setState} />
          )}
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

      {/* Global Ultra-Compact Background Mini-Popup + Stealth Game Mode + Live Reminders */}
      <FloatingCompanionDock
        state={state}
        onStateChange={setState}
        onNavigate={setSection}
        onTriggerCamera={handleTriggerCamera}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        state={state}
        onNavigate={setSection}
        onQuickPrompt={(p) => handleStartChatWithPrompt(p, false)}
        onToggleTheme={() => void handleToggleTheme()}
      />
    </div>
  );
}

export default App;
