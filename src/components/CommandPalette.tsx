import { useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  Bot,
  Brain,
  Clock,
  FlaskConical,
  FolderKanban,
  Globe,
  Home,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  UserCircle2,
  Wrench,
  X,
} from 'lucide-react';
import type { NavSection, SamayState } from '../../shared/types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  state: SamayState;
  onNavigate: (section: NavSection) => void;
  onQuickPrompt: (prompt: string) => void;
  onToggleTheme: () => void;
  onOpenVoiceGuide?: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint: string;
  action: () => void;
  icon: 'nav' | 'prompt' | 'memory' | 'setting';
}

export function CommandPalette({
  open,
  onClose,
  state,
  onNavigate,
  onQuickPrompt,
  onToggleTheme,
  onOpenVoiceGuide,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const items = useMemo<PaletteItem[]>(() => {
    const navItems: PaletteItem[] = [
      { id: 'nav-home', group: 'Navigate', label: 'Home Launchpad', hint: 'Luminous orb overview & quick tasks', icon: 'nav', action: () => onNavigate('home') },
      { id: 'nav-chat', group: 'Navigate', label: 'Chat Studio', hint: 'Streaming chat & voice dictation', icon: 'nav', action: () => onNavigate('chat') },
      { id: 'nav-live-voice', group: 'Navigate', label: 'Live Voice & Hands-Free STT', hint: 'MediaRecorder voice-to-text & Gemini Live audio', icon: 'nav', action: () => onNavigate('live-voice') },
      { id: 'nav-vibe-code', group: 'Navigate', label: 'Vibe Coding Studio', hint: 'Free open-source Antigravity / OpenCode coding agent', icon: 'nav', action: () => onNavigate('vibe-code') },
      { id: 'nav-companion', group: 'Navigate', label: 'Personal Companion Sandbox', hint: 'Privacy consent, exact reminders, inbox reader & camera', icon: 'nav', action: () => onNavigate('companion') },
      { id: 'nav-files', group: 'Navigate', label: 'Workspace Files & Folders', hint: 'Create folders, preview files & publish to website', icon: 'nav', action: () => onNavigate('files') },
      { id: 'nav-website', group: 'Navigate', label: 'My Website Publisher', hint: 'Add projects & content directly to your personal website', icon: 'nav', action: () => onNavigate('website') },
      { id: 'nav-agents', group: 'Navigate', label: 'Agents & Harness', hint: 'Parallel specialist orchestration', icon: 'nav', action: () => onNavigate('agents') },
      { id: 'nav-research', group: 'Navigate', label: 'Research Workbench', hint: 'Grounded search & citations', icon: 'nav', action: () => onNavigate('research') },
      { id: 'nav-memory', group: 'Navigate', label: 'Memory & Knowledge Graph', hint: '5-layer persistent context', icon: 'nav', action: () => onNavigate('memory') },
      { id: 'nav-skills', group: 'Navigate', label: 'Skills & MCP Hub', hint: 'Portable procedures & tool servers', icon: 'nav', action: () => onNavigate('skills') },
      { id: 'nav-auto', group: 'Navigate', label: 'Automation & Security', hint: 'Scheduled jobs, approvals, devices', icon: 'nav', action: () => onNavigate('automation') },
      { id: 'nav-profile', group: 'Navigate', label: 'Profile, GitHub Login & Socials', hint: 'User identity, GitHub OAuth & 10 social accounts', icon: 'nav', action: () => onNavigate('profile') },
      { id: 'nav-settings', group: 'Navigate', label: 'Settings & Model Routing', hint: 'Brain policies, voice, theme', icon: 'setting', action: () => onNavigate('settings') },
    ];

    const quickPrompts: PaletteItem[] = [
      ...(onOpenVoiceGuide
        ? [
            {
              id: 'qp-voice-guide',
              group: 'Voice Guide',
              label: 'Open Voice Commands Cheat Sheet (?)',
              hint: 'Searchable English & Nepali hands-free voice patterns',
              icon: 'nav' as const,
              action: onOpenVoiceGuide,
            },
          ]
        : []),
      {
        id: 'qp-brief',
        group: 'Quick Actions',
        label: 'Prepare today’s executive briefing',
        hint: 'Routes to Gemini 4 + Web Search',
        icon: 'prompt',
        action: () =>
          onQuickPrompt(
            'Prepare a concise executive briefing on my active SAMAY project priorities and any key developments in agentic AI workflows today.'
          ),
      },
      {
        id: 'qp-theme',
        group: 'Appearance',
        label: `Switch to ${state.settings.theme === 'dark' ? 'Sunny Day' : 'Emerald Night'} Theme`,
        hint: 'Toggle playful Day & Night workspace',
        icon: 'setting',
        action: onToggleTheme,
      },
    ];

    const memItems: PaletteItem[] = state.memories.slice(0, 5).map((m) => ({
      id: `mem-${m.id}`,
      group: 'Memory',
      label: m.title,
      hint: `${m.layer} · ${m.source}`,
      icon: 'memory',
      action: () => onNavigate('memory'),
    }));

    return [...navItems, ...quickPrompts, ...memItems];
  }, [
    state.memories,
    state.settings.theme,
    onNavigate,
    onQuickPrompt,
    onToggleTheme,
    onOpenVoiceGuide,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.hint.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q)
    );
  }, [items, query]);

  if (!open) return null;

  const iconFor = (item: PaletteItem) => {
    if (item.id === 'nav-home') return <Home className="w-4 h-4" />;
    if (item.id === 'nav-chat') return <MessageSquare className="w-4 h-4" />;
    if (item.id === 'nav-live-voice' || item.id === 'qp-voice-guide')
      return <AudioLines className="w-4 h-4" />;
    if (item.id === 'nav-vibe-code') return <Terminal className="w-4 h-4" />;
    if (item.id === 'nav-companion') return <ShieldCheck className="w-4 h-4" />;
    if (item.id === 'nav-files') return <FolderKanban className="w-4 h-4" />;
    if (item.id === 'nav-website') return <Globe className="w-4 h-4" />;
    if (item.id === 'nav-agents') return <Bot className="w-4 h-4" />;
    if (item.id === 'nav-research') return <FlaskConical className="w-4 h-4" />;
    if (item.id === 'nav-memory' || item.icon === 'memory') return <Brain className="w-4 h-4" />;
    if (item.id === 'nav-skills') return <Wrench className="w-4 h-4" />;
    if (item.id === 'nav-auto') return <Clock className="w-4 h-4" />;
    if (item.id === 'nav-profile') return <UserCircle2 className="w-4 h-4" />;
    return <Settings className="w-4 h-4" />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center samay-safe-modal pt-[max(env(safe-area-inset-top,0px),10vh)] bg-black/45 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div
        className="w-full max-w-xl rounded-3xl samay-glass shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200/70 dark:border-emerald-400/15">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to Voice Guide, Live Voice, Files, or search memory..."
            className="w-full min-h-[36px] bg-transparent text-sm text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="min-w-[44px] min-h-[44px] md:min-w-[34px] md:min-h-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200 rounded-xl cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[54dvh] overflow-y-auto py-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500 dark:text-emerald-200/65">
              No matching commands or memories.
            </p>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  item.action();
                  onClose();
                }}
                className="w-full min-h-[48px] flex items-center justify-between gap-4 px-4 py-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-emerald-400/12 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-slate-400 dark:text-emerald-300/75 shrink-0">
                    {iconFor(item)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-emerald-50 truncate">
                      {item.label}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-emerald-200/65 truncate">
                      {item.hint}
                    </div>
                  </div>
                </div>
                <span className="text-xs text-slate-400 dark:text-emerald-300/60 shrink-0">
                  {item.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
