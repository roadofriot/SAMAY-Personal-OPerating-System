import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Bell,
  Bot,
  Camera,
  Check,
  Code2,
  Copy,
  FlaskConical,
  FolderKanban,
  Gamepad2,
  Globe,
  Home,
  Mail,
  Mic,
  Moon,
  Play,
  Search,
  Settings,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';

export type VoiceCommandCategory =
  | 'reminders'
  | 'navigation'
  | 'vibe-code'
  | 'camera'
  | 'tone'
  | 'system';

export interface VoiceCommandItem {
  id: string;
  category: VoiceCommandCategory;
  title: string;
  intent: string;
  engines: Array<'Open Jarvis Live' | 'Continuous STT'>;
  description: string;
  phrases: string[];
  nepaliExample: string;
  keywords: string[];
  tryPhrase: string;
}

const CATEGORIES: Array<{
  id: 'all' | VoiceCommandCategory;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'reminders', label: 'Reminders & Inbox' },
  { id: 'navigation', label: 'Navigation' },
  { id: 'vibe-code', label: 'Vibe Coding' },
  { id: 'camera', label: 'Camera & Vision' },
  { id: 'tone', label: 'Tone & Persona' },
  { id: 'system', label: 'System' },
];

export const SAMAY_VOICE_COMMANDS: VoiceCommandItem[] = [
  {
    id: 'cmd-reminder-quick',
    category: 'reminders',
    title: 'Set a Timed Reminder',
    intent: 'set_reminder',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Schedules a private SAMAY reminder with an automatic audio chime and alert banner when due.',
    phrases: [
      'Remind me in 10 minutes to review the pull request',
      'Set a reminder for team standup in 30 minutes',
    ],
    nepaliExample: 'मलाई १५ मिनेटमा कल गर्न रिमाइन्डर सेट गर',
    keywords: ['alarm', 'schedule', 'timer', 'notify', 'due', 'task'],
    tryPhrase: 'Remind me in 10 minutes to stretch and hydrate',
  },
  {
    id: 'cmd-inbox-summary',
    category: 'reminders',
    title: 'Check Emails & Unread Messages',
    intent: 'check_inbox',
    engines: ['Continuous STT'],
    description:
      'Reads and summarizes urgent unread emails and sandbox messages hands-free in plain speech.',
    phrases: [
      'Check my emails and tell me what is urgent',
      'Summarize my latest unread messages',
    ],
    nepaliExample: 'मेरो मेल चेक गर र के लेखेको छ भन',
    keywords: ['mail', 'gmail', 'inbox', 'unread', 'messages', 'urgent'],
    tryPhrase: 'Check my inbox and summarize unread messages',
  },
  {
    id: 'cmd-vibe-code',
    category: 'vibe-code',
    title: 'Launch Vibe Coding Studio',
    intent: 'vibe_code',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Opens SAMAY Vibe Coding Studio to generate, inspect, and apply code in Python, Java, Flutter, TypeScript, or React.',
    phrases: [
      'Open Vibe Coding to build a React dashboard',
      'Let us write a Python FastAPI endpoint',
    ],
    nepaliExample: 'भाइब कोडिङ खोल, नयाँ एप बनाऔँ',
    keywords: ['code', 'python', 'java', 'flutter', 'react', 'typescript', 'developer', 'build'],
    tryPhrase: 'Open Vibe Coding Studio',
  },
  {
    id: 'cmd-camera-snap',
    category: 'camera',
    title: 'Capture & Analyze a Photo',
    intent: 'open_camera',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Opens the privacy camera sandbox, snaps a frame automatically, and analyzes it with SAMAY Vision.',
    phrases: ['Open camera and take a photo', 'Snap a picture of my whiteboard'],
    nepaliExample: 'क्यामेरा खोल अनि फोटो खिच',
    keywords: ['photo', 'picture', 'snap', 'vision', 'scan', 'whiteboard'],
    tryPhrase: 'Open camera and take a photo',
  },
  {
    id: 'cmd-camera-preview',
    category: 'camera',
    title: 'Open Camera Preview Only',
    intent: 'open_camera',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Opens the sandboxed camera viewfinder without capturing until you confirm manually.',
    phrases: ['Open the camera viewfinder', 'Launch camera preview'],
    nepaliExample: 'क्यामेरा मात्र खोल',
    keywords: ['viewfinder', 'webcam', 'lens', 'camera'],
    tryPhrase: 'Open the camera viewfinder',
  },
  {
    id: 'cmd-open-files',
    category: 'navigation',
    title: 'Open Files & Google Drive',
    intent: 'open_files',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Opens the Files & Folders explorer with previews, resumable downloads, and your Google Drive tab.',
    phrases: ['Open my files workspace', 'Show my folders and Google Drive'],
    nepaliExample: 'मेरो फाइल र फोल्डरहरू देखाऊ',
    keywords: ['drive', 'folders', 'documents', 'downloads', 'storage'],
    tryPhrase: 'Open my workspace files',
  },
  {
    id: 'cmd-open-research',
    category: 'navigation',
    title: 'Open Research Workbench',
    intent: 'open_research',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Switches to live web-grounded Research Workbench for cited investigations and shareable summaries.',
    phrases: ['Open Research Workbench', 'Switch to deep research mode'],
    nepaliExample: 'रिसर्च टुल खोल',
    keywords: ['search', 'citations', 'web', 'study', 'report'],
    tryPhrase: 'Open Research Workbench',
  },
  {
    id: 'cmd-open-agents',
    category: 'navigation',
    title: 'Open Multi-Agent Harness',
    intent: 'open_agents',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Navigates to the Agents & Harness view to orchestrate parallel specialist runs and task plans.',
    phrases: ['Open Agents and Harness', 'Show my AI agents'],
    nepaliExample: 'एजेन्ट्स प्यानल खोल',
    keywords: ['orchestrate', 'workflow', 'multi-agent', 'harness', 'specialists'],
    tryPhrase: 'Open Agents and Harness',
  },
  {
    id: 'cmd-open-website',
    category: 'navigation',
    title: 'Open My Website Publisher',
    intent: 'navigate_website',
    engines: ['Open Jarvis Live'],
    description:
      'Jumps to My Website studio to publish projects, write updates, or prepare social showcase links.',
    phrases: ['Open My Website builder', 'Go to my personal website studio'],
    nepaliExample: 'मेरो वेबसाइट स्टुडियो खोल',
    keywords: ['publish', 'portfolio', 'site', 'web'],
    tryPhrase: 'Open My Website builder',
  },
  {
    id: 'cmd-open-home',
    category: 'navigation',
    title: 'Return to Home Dashboard',
    intent: 'navigate_home',
    engines: ['Open Jarvis Live'],
    description:
      'Brings you back to the SAMAY Home launchpad with active projects and quick actions.',
    phrases: ['Go back to Home dashboard', 'Take me to the main screen'],
    nepaliExample: 'होम स्क्रिनमा जाऔँ',
    keywords: ['dashboard', 'launchpad', 'main', 'overview'],
    tryPhrase: 'Go back to Home dashboard',
  },
  {
    id: 'cmd-open-settings',
    category: 'navigation',
    title: 'Open Settings, AI Modes & Battery',
    intent: 'open_settings',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Opens Settings to switch Cloud-First, Hybrid, or Offline-Only modes and inspect battery & token usage.',
    phrases: ['Open Settings dashboard', 'Show AI mode and battery settings'],
    nepaliExample: 'सेटिङ्स खोल',
    keywords: ['offline', 'cloud', 'hybrid', 'battery', 'tokens', 'preferences'],
    tryPhrase: 'Open Settings',
  },
  {
    id: 'cmd-tone-concise',
    category: 'tone',
    title: 'Shift to Crisp Executive Style',
    intent: 'tone_adapt',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Steers SAMAY into concise Open Jarvis delivery with short, direct answers and zero fluff.',
    phrases: [
      'Be super concise and give me bullet points only',
      'Switch to executive Open Jarvis tone',
    ],
    nepaliExample: 'छोटो र सिधा उत्तर देऊ',
    keywords: ['jarvis', 'short', 'brief', 'direct', 'professional', 'personality'],
    tryPhrase: 'Switch to a concise executive style and summarize my top priority',
  },
  {
    id: 'cmd-tone-empathetic',
    category: 'tone',
    title: 'Shift to Warm Empathetic Style',
    intent: 'tone_adapt',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Engages supportive, unhurried Kopila tone when you are stressed, tired, or thinking out loud.',
    phrases: [
      'I am feeling overwhelmed, walk me through this calmly',
      'Talk to me casually in Nepali and English',
    ],
    nepaliExample: 'मलाई अलिकति गाह्रो भइरहेको छ, विस्तारै सम्झाऊ न',
    keywords: ['kopila', 'calm', 'empathy', 'supportive', 'casual', 'stressed'],
    tryPhrase: 'Help me plan my next hour calmly and step by step',
  },
  {
    id: 'cmd-tone-technical',
    category: 'tone',
    title: 'Shift to Deep Technical Partner',
    intent: 'tone_adapt',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Adapts responses to senior architecture and debugging depth with precise engineering tradeoffs.',
    phrases: [
      'Go deep technical on WebGPU memory limits',
      'Act as my pair-programming architect',
    ],
    nepaliExample: 'टेक्निकल डिटेलमा आर्किटेक्चर बुझाऊ',
    keywords: ['architect', 'engineering', 'debug', 'deep', 'technical'],
    tryPhrase: 'Explain offline WebGPU caching tradeoffs from an architecture perspective',
  },
  {
    id: 'cmd-toggle-theme',
    category: 'system',
    title: 'Switch Day / Night Theme',
    intent: 'toggle_theme',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Instantly toggles the SAMAY workspace between luminous Day Mode and Emerald-Obsidian Night Mode.',
    phrases: ['Switch to dark mode', 'Change theme to light mode'],
    nepaliExample: 'नाइट थिम अन गर',
    keywords: ['dark', 'light', 'day', 'night', 'appearance', 'color'],
    tryPhrase: 'Toggle day and night theme',
  },
  {
    id: 'cmd-toggle-stealth',
    category: 'system',
    title: 'Activate Stealth / Game Mode Orb',
    intent: 'toggle_stealth',
    engines: ['Continuous STT'],
    description:
      'Collapses SAMAY into the semi-transparent draggable orb for distraction-free focus (double-tap to restore).',
    phrases: ['Enable Game Mode overlay', 'Activate stealth orb mode'],
    nepaliExample: 'गेम मोड अन गर',
    keywords: ['game', 'orb', 'minimal', 'hide', 'focus', 'stealth'],
    tryPhrase: 'Enable stealth game mode',
  },
  {
    id: 'cmd-general-chat',
    category: 'system',
    title: 'Multilingual Q&A & Brainstorming',
    intent: 'chat',
    engines: ['Open Jarvis Live', 'Continuous STT'],
    description:
      'Speak naturally in English, Nepali, or Hindi for instant spoken answers, summaries, and idea exploration.',
    phrases: [
      'Summarize my active project priorities',
      'Give me three launch ideas for my current project',
    ],
    nepaliExample: 'आजको मेरो मुख्य कामहरू के के छन्?',
    keywords: ['ask', 'question', 'brainstorm', 'nepali', 'hindi', 'english', 'summary'],
    tryPhrase: 'Summarize my active workspace priorities in two sentences',
  },
];

function getCommandIcon(item: VoiceCommandItem) {
  switch (item.id) {
    case 'cmd-open-files':
      return FolderKanban;
    case 'cmd-open-research':
      return FlaskConical;
    case 'cmd-open-agents':
      return Bot;
    case 'cmd-open-website':
      return Globe;
    case 'cmd-open-home':
      return Home;
    case 'cmd-open-settings':
      return Settings;
    case 'cmd-toggle-theme':
      return Moon;
    case 'cmd-toggle-stealth':
      return Gamepad2;
    case 'cmd-inbox-summary':
      return Mail;
    default:
      break;
  }
  switch (item.category) {
    case 'reminders':
      return Bell;
    case 'camera':
      return Camera;
    case 'vibe-code':
      return Code2;
    case 'tone':
      return Sliders;
    default:
      return Sparkles;
  }
}

interface VoiceCommandsOverlayProps {
  open: boolean;
  onClose: () => void;
  onTryCommand: (phrase: string) => void;
}

export function VoiceCommandsOverlay({
  open,
  onClose,
  onTryCommand,
}: VoiceCommandsOverlayProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | VoiceCommandCategory>('all');
  const [languageView, setLanguageView] = useState<'both' | 'en' | 'np'>('both');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (
        e.key === '/' &&
        document.activeElement !== searchInputRef.current
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [open, onClose]);

  const queryMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SAMAY_VOICE_COMMANDS;
    return SAMAY_VOICE_COMMANDS.filter((item) => {
      return (
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.intent.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.engines.some((e) => e.toLowerCase().includes(q)) ||
        item.keywords.some((k) => k.toLowerCase().includes(q)) ||
        item.phrases.some((p) => p.toLowerCase().includes(q)) ||
        item.nepaliExample.toLowerCase().includes(q)
      );
    });
  }, [query]);

  const categoryCounts = useMemo(() => {
    const counts: Record<'all' | VoiceCommandCategory, number> = {
      all: queryMatches.length,
      reminders: 0,
      navigation: 0,
      'vibe-code': 0,
      camera: 0,
      tone: 0,
      system: 0,
    };
    for (const item of queryMatches) {
      counts[item.category] += 1;
    }
    return counts;
  }, [queryMatches]);

  const filtered = useMemo(() => {
    if (category === 'all') return queryMatches;
    return queryMatches.filter((item) => item.category === category);
  }, [queryMatches, category]);

  if (!open) return null;

  const handleCopyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const handleSpeakPreview = (item: VoiceCommandItem) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    if (speakingId === item.id) {
      setSpeakingId(null);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(item.phrases[0] || item.tryPhrase);
    utterance.rate = 1.0;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(item.id);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-commands-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center samay-safe-modal bg-slate-950/60 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88dvh] flex flex-col samay-glass rounded-3xl border border-slate-200/80 dark:border-emerald-400/20 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Sheet Grab Indicator */}
        <div className="sm:hidden pt-2 pb-0.5 flex justify-center shrink-0" aria-hidden="true">
          <span className="w-10 h-1 rounded-full bg-slate-300/90 dark:bg-emerald-400/30" />
        </div>

        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shrink-0">
              <AudioLines className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2
                id="voice-commands-modal-title"
                className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-emerald-50 truncate"
              >
                Voice Commands Cheat Sheet
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/75 truncate">
                Learn hands-free patterns in English or Nepali, copy any phrase, or run it live.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close voice commands cheat sheet"
            className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] rounded-xl samay-card flex items-center justify-center text-slate-600 dark:text-emerald-200 hover:text-slate-950 dark:hover:text-white transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search, Language Toggle & Category Filters */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200/60 dark:border-emerald-400/12 space-y-3 shrink-0 bg-white/40 dark:bg-[#051811]/45">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 dark:text-emerald-300/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search commands, intents, or phrases (e.g. reminder, camera, Python, theme, नेपाली)..."
                aria-label="Search voice commands"
                className="w-full min-h-[44px] md:min-h-[38px] pl-10 pr-10 py-2 rounded-xl samay-card text-sm md:text-xs text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 dark:placeholder:text-emerald-200/45 focus:outline-none focus:ring-2 focus:ring-sky-500/40 dark:focus:ring-emerald-400/40"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search query"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-emerald-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Language Example Segmented Filter */}
            <div
              role="group"
              aria-label="Phrase language examples"
              className="inline-flex items-center p-1 rounded-xl bg-slate-200/65 dark:bg-emerald-950/70 border border-slate-200/80 dark:border-emerald-400/15 self-start sm:self-auto shrink-0"
            >
              {(
                [
                  { id: 'both', label: 'Both' },
                  { id: 'en', label: 'English' },
                  { id: 'np', label: 'नेपाली' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLanguageView(opt.id)}
                  className={`min-h-[36px] md:min-h-[30px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    languageView === opt.id
                      ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 font-semibold shadow-xs'
                      : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-950 dark:hover:text-emerald-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Category Filter Tabs */}
          <div
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1"
            role="tablist"
            aria-label="Voice command categories"
          >
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              const count = categoryCounts[cat.id];
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(cat.id)}
                  className={`min-h-[40px] md:min-h-[32px] px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 font-semibold'
                      : 'bg-white/70 dark:bg-[#071F17]/75 border border-slate-200/75 dark:border-emerald-400/15 text-slate-600 dark:text-emerald-200/80 hover:text-slate-950 dark:hover:text-emerald-50'
                  }`}
                >
                  <span>{cat.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'opacity-85' : 'opacity-60'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Commands Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {filtered.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-medium text-slate-700 dark:text-emerald-100">
                No voice commands match &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Try searching for reminder, inbox, camera, Vibe Coding, theme, or switch back to All.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('all');
                }}
                className="min-h-[44px] md:min-h-[36px] px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filtered.map((item) => {
                const Icon = getCommandIcon(item);
                const isCardCopied = copiedKey === item.id;
                const isSpeaking = speakingId === item.id;
                return (
                  <article
                    key={item.id}
                    className="samay-card rounded-2xl p-4 flex flex-col justify-between gap-3.5 border border-slate-200/75 dark:border-emerald-400/15"
                  >
                    <div className="space-y-2.5">
                      {/* Title & Quiet Unboxed Metadata */}
                      <div className="flex items-start gap-2.5">
                        <span className="w-8 h-8 rounded-xl bg-sky-500/10 dark:bg-emerald-500/15 text-[#0E3A5D] dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-emerald-50 leading-snug">
                            {item.title}
                          </h3>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-emerald-200/65 mt-0.5">
                            <span>{item.engines.join(' · ')}</span>
                            <span aria-hidden="true">/</span>
                            <span className="font-mono">{item.intent}</span>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-emerald-100/75 leading-relaxed">
                        {item.description}
                      </p>

                      {/* Click-to-Copy Spoken Phrases */}
                      <div className="space-y-1.5 pt-0.5">
                        {languageView !== 'np' &&
                          item.phrases.map((phrase, idx) => {
                            const phraseKey = `${item.id}-en-${idx}`;
                            const phraseCopied = copiedKey === phraseKey;
                            return (
                              <button
                                key={phrase}
                                type="button"
                                onClick={() => handleCopyText(phraseKey, phrase)}
                                title="Click to copy phrase"
                                className="w-full min-h-[40px] md:min-h-[34px] text-left flex items-center justify-between gap-2 text-xs font-medium text-slate-800 dark:text-emerald-50 bg-slate-900/[0.04] dark:bg-emerald-950/65 hover:bg-slate-900/[0.08] dark:hover:bg-emerald-900/60 rounded-xl px-3 py-2 transition-colors cursor-pointer"
                              >
                                <span className="leading-snug">&ldquo;{phrase}&rdquo;</span>
                                <span className="shrink-0 text-[11px] text-slate-400 dark:text-emerald-300/70">
                                  {phraseCopied ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="w-3 h-3 opacity-70" />
                                  )}
                                </span>
                              </button>
                            );
                          })}

                        {languageView !== 'en' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(`${item.id}-np`, item.nepaliExample)
                            }
                            title="Click to copy Nepali example"
                            className="w-full min-h-[40px] md:min-h-[34px] text-left flex items-center justify-between gap-2 text-xs text-sky-900 dark:text-emerald-200 bg-sky-500/[0.08] dark:bg-emerald-500/[0.12] hover:bg-sky-500/[0.13] dark:hover:bg-emerald-500/[0.18] rounded-xl px-3 py-2 transition-colors cursor-pointer"
                          >
                            <span className="leading-snug">
                              <span className="font-semibold opacity-75 mr-1.5">नेपाली:</span>
                              &ldquo;{item.nepaliExample}&rdquo;
                            </span>
                            <span className="shrink-0 text-sky-700/70 dark:text-emerald-300/70">
                              {copiedKey === `${item.id}-np` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3 opacity-70" />
                              )}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Action Bar with 44px Mobile Touch Targets */}
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-200/60 dark:border-emerald-400/12">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSpeakPreview(item)}
                          title="Listen to spoken phrase example"
                          aria-label={`Hear example for ${item.title}`}
                          className={`min-h-[40px] min-w-[40px] md:min-h-[32px] md:min-w-[32px] px-2.5 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                            isSpeaking
                              ? 'bg-sky-500/15 text-[#0E3A5D] dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'text-slate-600 dark:text-emerald-200/80 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline whitespace-nowrap">
                            {isSpeaking ? 'Speaking' : 'Hear'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyText(item.id, item.tryPhrase)}
                          className="min-h-[40px] md:min-h-[32px] px-2.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-emerald-200/80 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {isCardCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onTryCommand(item.tryPhrase);
                        }}
                        className="min-h-[40px] md:min-h-[32px] px-3.5 py-1.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Try Now</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Clean Unboxed Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200/70 dark:border-emerald-400/15 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-emerald-200/70 shrink-0 bg-white/40 dark:bg-[#051811]/45">
          <div className="flex items-center gap-2 min-w-0">
            <Mic className="w-3.5 h-3.5 shrink-0 text-[#0E3A5D] dark:text-emerald-400" />
            <span className="truncate">
              Press <kbd className="font-mono px-1.5 py-0.5 rounded bg-slate-900/8 dark:bg-emerald-400/15 text-[11px]">?</kbd> anywhere to open · <kbd className="font-mono px-1.5 py-0.5 rounded bg-slate-900/8 dark:bg-emerald-400/15 text-[11px]">/</kbd> to search
            </span>
          </div>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            {filtered.length} of {SAMAY_VOICE_COMMANDS.length} commands
          </span>
        </div>
      </div>
    </div>
  );
}
