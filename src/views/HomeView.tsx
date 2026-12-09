import { useMemo, useState } from 'react';
import {
  AudioLines,
  FolderKanban,
  FolderPlus,
  Globe,
  Mic,
  Paperclip,
  Plus,
  Search,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { NavSection, ProjectWorkspace, SamayState } from '../../shared/types';
import { SamayOrb } from '../components/SamayOrb';
import { ShareArtifactModal, type ShareSourcePayload } from '../components/ShareArtifactModal';

interface HomeViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onStartChatWithPrompt: (prompt: string, voiceMode?: boolean) => void;
  onNavigate: (section: NavSection) => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, goal: string) => Promise<void>;
  onOpenConversation: (conversationId: string) => void;
  onNewChat: () => void;
}

const FEATURE_TILES: Array<{
  id: string;
  label: string;
  sublabel: string;
  target: NavSection;
  icon: typeof AudioLines;
}> = [
  {
    id: 'tile-live-voice',
    label: 'Hands-Free Voice',
    sublabel: 'Real-time STT & Gemini Live',
    target: 'live-voice',
    icon: AudioLines,
  },
  {
    id: 'tile-vibe-code',
    label: 'Vibe Coding Studio',
    sublabel: 'Free open-source coding agent',
    target: 'vibe-code',
    icon: Terminal,
  },
  {
    id: 'tile-companion',
    label: 'Companion Sandbox',
    sublabel: 'Reminders, inbox & camera',
    target: 'companion',
    icon: ShieldCheck,
  },
  {
    id: 'tile-files',
    label: 'Folders & Files',
    sublabel: 'Preview, edit & publish',
    target: 'files',
    icon: FolderKanban,
  },
];

export function HomeView({
  state,
  onStateChange,
  onStartChatWithPrompt,
  onNavigate,
  onSelectProject,
  onCreateProject,
  onOpenConversation,
  onNewChat,
}: HomeViewProps) {
  const [input, setInput] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  const [useDeepSearch, setUseDeepSearch] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjGoal, setNewProjGoal] = useState('');
  const [savingProj, setSavingProj] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareSourcePayload | null>(null);

  const openShareProject = (project: ProjectWorkspace) => {
    setShareTarget({
      sourceType: 'project',
      sourceId: project.id,
      title: project.name,
      summary: project.summary || project.goal,
      rawContent: `Goal: ${project.goal}\nStatus: ${project.status}\nSummary: ${project.summary}\nTags: ${project.tags.join(', ')}`,
      tags: project.tags,
      demoUrl: state.settings.userProfile.website || undefined,
      repoUrl: project.repoUrl,
      metadata: {
        tags: project.tags,
      },
    });
  };

  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');

  const filteredConversations = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return state.conversations;
    return state.conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [state.conversations, historySearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const prefix = useDeepSearch ? '[Use live web search] ' : '';
    onStartChatWithPrompt(`${prefix}${input.trim()}`, false);
    setInput('');
  };

  const handleAddProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    setSavingProj(true);
    try {
      await onCreateProject(newProjName.trim(), newProjGoal.trim());
      setNewProjName('');
      setNewProjGoal('');
      setCreatingProject(false);
    } finally {
      setSavingProj(false);
    }
  };

  return (
    <div className="min-h-full flex gap-4 p-1 sm:p-2">
      {/* Floating Chat History Column (inspired by reference image 1) */}
      <aside className="hidden lg:flex w-68 shrink-0 flex-col samay-glass rounded-3xl p-4 gap-3.5 h-fit sticky top-2">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
            Chat History
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-emerald-300/65">
            {state.conversations.length}
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Search chats..."
            className="w-full rounded-xl pl-8 pr-3 py-2 text-xs bg-white/80 dark:bg-[#051811]/80 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={onNewChat}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 shadow-md shadow-sky-900/15 dark:shadow-emerald-500/25 transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Chat</span>
        </button>

        <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
          {filteredConversations.map((conv) => {
            const preview =
              conv.messages[conv.messages.length - 1]?.content?.slice(0, 74) ||
              'Start a fresh conversation with SAMAY.';
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onOpenConversation(conv.id)}
                className="w-full text-left p-3 rounded-2xl samay-card hover:border-sky-300 dark:hover:border-emerald-400/40 transition-all space-y-1 cursor-pointer"
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50 line-clamp-1">
                  {conv.title}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-emerald-200/65 line-clamp-2 leading-relaxed">
                  {preview}
                </p>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Luminous Centerpiece Stage */}
      <div className="flex-1 min-w-0 max-w-4xl mx-auto px-2 sm:px-5 py-3 sm:py-5 space-y-7">
        {/* Centered Luminous 3D Orb + Welcome Hero */}
        <section className="flex flex-col items-center text-center space-y-4">
          <SamayOrb
            theme={state.settings.theme}
            size="md"
            status="idle"
            onClick={() => onNavigate('live-voice')}
          />

          <div className="space-y-1.5 max-w-lg">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-emerald-50 [text-wrap:balance]">
              Welcome To{' '}
              <span className="bg-gradient-to-r from-[#1D63DC] to-[#38BDF8] dark:from-emerald-300 dark:to-teal-400 bg-clip-text text-transparent">
                SAMAY
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-emerald-100/75 leading-relaxed">
              Hands-free voice companion, free open-source Vibe Coding studio, and private local workspace.
            </p>
          </div>

          {/* 2x2 Action Cards Grid (matching reference image 1) */}
          <div className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
            {FEATURE_TILES.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => onNavigate(tile.target)}
                  className="group flex items-center justify-between gap-3 p-3.5 rounded-2xl samay-card hover:border-sky-300 dark:hover:border-emerald-400/40 hover:-translate-y-0.5 transition-all text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500/20 dark:border dark:border-emerald-400/30 text-white dark:text-emerald-300 flex items-center justify-center shrink-0 shadow-sm">
                      <Icon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50 truncate">
                        {tile.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-emerald-200/65 truncate">
                        {tile.sublabel}
                      </div>
                    </div>
                  </div>
                  <span className="w-7 h-7 rounded-full border border-slate-200 dark:border-emerald-400/25 flex items-center justify-center text-slate-500 dark:text-emerald-300 group-hover:bg-[#0E3A5D] group-hover:text-white dark:group-hover:bg-emerald-500 dark:group-hover:text-emerald-950 transition-colors shrink-0">
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </button>
              );
            })}
          </div>

          {/* Floating Bottom Composer Deck (matching reference image 1) */}
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-2xl samay-glass rounded-3xl p-3 sm:p-4 text-left space-y-3 focus-within:ring-2 focus-within:ring-sky-400/40 dark:focus-within:ring-emerald-400/40 transition-all"
          >
            <div className="flex items-start gap-2.5 px-1">
              <Sparkles className="w-4 h-4 mt-1.5 text-sky-600 dark:text-emerald-400 shrink-0" />
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim()) {
                      const prefix = useDeepSearch ? '[Use live web search] ' : '';
                      onStartChatWithPrompt(`${prefix}${input.trim()}`, false);
                      setInput('');
                    }
                  }
                }}
                rows={2}
                placeholder="Describe what you want to create with SAMAY..."
                className="w-full resize-none bg-transparent text-[15px] text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 dark:placeholder:text-emerald-200/45 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200/70 dark:border-emerald-400/15">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('files')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl samay-card text-xs font-medium text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 whitespace-nowrap cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Workspace Files</span>
                </button>

                <button
                  type="button"
                  onClick={() => setUseDeepSearch((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    useDeepSearch
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                      : 'samay-card text-slate-700 dark:text-emerald-100'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Live Web</span>
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('live-voice')}
                  title="Start Live Voice Conversation"
                  aria-label="Start Live Voice Conversation"
                  className="w-9 h-9 rounded-xl samay-card flex items-center justify-center text-slate-700 dark:text-emerald-200 hover:text-[#0E3A5D] dark:hover:text-emerald-300 hover:scale-105 transition-all cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                </button>

                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message to SAMAY"
                  className="w-9 h-9 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center hover:opacity-95 disabled:opacity-40 transition-all shadow-md cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Secondary Workspace Overview: Projects & Approvals */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-5 pt-2">
          <div className="md:col-span-7 samay-glass rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Active Projects
              </h2>
              <div className="flex items-center gap-3">
                {state.projects.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const target =
                        state.projects.find((p) => p.id === state.activeProjectId) ||
                        state.projects[0];
                      if (target) openShareProject(target);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-emerald-200/80 hover:text-[#0E3A5D] dark:hover:text-emerald-300 cursor-pointer whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share to Social</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCreatingProject((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D63DC] dark:text-emerald-300 hover:underline cursor-pointer whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>{creatingProject ? 'Cancel' : 'New project'}</span>
                </button>
              </div>
            </div>

            {creatingProject && (
              <form onSubmit={handleAddProject} className="space-y-2.5 p-3.5 rounded-2xl samay-card">
                <input
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="Project name"
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
                <input
                  value={newProjGoal}
                  onChange={(e) => setNewProjGoal(e.target.value)}
                  placeholder="Primary objective"
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingProj || !newProjName.trim()}
                    className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-45"
                  >
                    {savingProj ? 'Creating...' : 'Create'}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2.5">
              {state.projects.map((project) => {
                const isActive = project.id === state.activeProjectId;
                return (
                  <div
                    key={project.id}
                    className="p-3.5 rounded-2xl samay-card flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-emerald-50">
                        <span className="truncate">{project.name}</span>
                        {isActive && (
                          <span className="text-[11px] font-medium text-sky-600 dark:text-emerald-300 shrink-0">
                            · Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-emerald-200/70 line-clamp-2">
                        {project.summary}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openShareProject(project)}
                        title={`Share ${project.name} to social media`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium border border-slate-200/80 dark:border-emerald-400/20 text-slate-600 dark:text-emerald-200 hover:border-[#0E3A5D] hover:text-[#0E3A5D] dark:hover:border-emerald-400 dark:hover:text-emerald-100 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Share</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectProject(project.id);
                          onNavigate('chat');
                        }}
                        className="px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-900/5 dark:bg-emerald-400/12 text-slate-800 dark:text-emerald-100 hover:bg-[#0E3A5D] hover:text-white dark:hover:bg-emerald-500 dark:hover:text-emerald-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isActive ? 'Open' : 'Switch'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="md:col-span-5 samay-glass rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Attention & Workspace
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('automation')}
                className="text-xs font-semibold text-[#1D63DC] dark:text-emerald-300 hover:underline cursor-pointer"
              >
                Queue
              </button>
            </div>

            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                All tool gates clear. No pending approvals right now.
              </p>
            ) : (
              <div className="space-y-2.5">
                {pendingApprovals.map((appr) => (
                  <button
                    key={appr.id}
                    type="button"
                    onClick={() => onNavigate('automation')}
                    className="w-full text-left p-3.5 rounded-2xl samay-card hover:border-amber-400/60 transition-colors space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      <span>Approval needed · {appr.riskLevel} risk</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50">
                      {appr.actionTitle}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-emerald-200/65">
                      {appr.requestedByAgent} · {appr.toolName}
                    </div>
                  </button>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-200/70 dark:border-emerald-400/15 grid grid-cols-3 gap-2 text-center font-mono tabular-nums">
              <button
                type="button"
                onClick={() => onNavigate('files')}
                className="p-2.5 rounded-2xl samay-card hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <div className="text-base font-bold text-slate-900 dark:text-emerald-50">
                  {state.files?.length ?? 0}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Files</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('memory')}
                className="p-2.5 rounded-2xl samay-card hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <div className="text-base font-bold text-slate-900 dark:text-emerald-50">
                  {state.memories.length}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Memories</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="p-2.5 rounded-2xl samay-card hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer"
              >
                <div className="text-base font-bold text-slate-900 dark:text-emerald-50">
                  {state.socials.filter((s) => s.connected).length}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-emerald-200/65">Socials</div>
              </button>
            </div>
          </div>
        </section>
      </div>

      <ShareArtifactModal
        open={Boolean(shareTarget)}
        source={shareTarget}
        state={state}
        onStateChange={onStateChange}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
