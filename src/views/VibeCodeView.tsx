import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Cpu,
  FileCode2,
  FolderOpen,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
} from 'lucide-react';
import type {
  NavSection,
  SamayState,
  VibeCodeRun,
  VibeLanguageStack,
  VibeToolingMode,
} from '../../shared/types';
import { samayApi } from '../lib/api';

interface VibeCodeViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onNavigate: (section: NavSection) => void;
}

const LANGUAGE_STACKS: Array<{
  id: VibeLanguageStack;
  label: string;
  ext: string;
  templatePrompt: string;
}> = [
  {
    id: 'python',
    label: 'Python',
    ext: '.py',
    templatePrompt:
      'Build a production-ready FastAPI + Pydantic async service in Python with clean type hints, input validation, and pytest unit tests.',
  },
  {
    id: 'java',
    label: 'Java',
    ext: '.java',
    templatePrompt:
      'Create a clean Java 21 Spring Boot REST controller, service interface, record DTOs, and JUnit 5 tests with strict validation.',
  },
  {
    id: 'flutter',
    label: 'Flutter / Dart',
    ext: '.dart',
    templatePrompt:
      'Build a Material 3 Flutter mobile screen in Dart with null safety, offline-cached list state, and responsive dark/light theming.',
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    ext: '.ts',
    templatePrompt:
      'Write a strict TypeScript HTTP Range resumable downloader utility with typed chunk progress callbacks and retry backoff.',
  },
  {
    id: 'react',
    label: 'React',
    ext: '.tsx',
    templatePrompt:
      'Create a responsive React 19 + Tailwind CSS analytics dashboard component with keyboard accessibility and clean TypeScript props.',
  },
  {
    id: 'go',
    label: 'Go',
    ext: '.go',
    templatePrompt:
      'Implement a concurrent Go worker pool with context cancellation, structured errors, and table-driven unit tests.',
  },
  {
    id: 'rust',
    label: 'Rust',
    ext: '.rs',
    templatePrompt:
      'Write a safe Rust CLI parser and async file checksum verifier using Result error handling and cargo unit tests.',
  },
  {
    id: 'sql',
    label: 'SQL',
    ext: '.sql',
    templatePrompt:
      'Design a normalized PostgreSQL schema with composite indexes, foreign keys, and parameterized migration queries.',
  },
  {
    id: 'fullstack',
    label: 'Full-Stack',
    ext: 'multi',
    templatePrompt:
      'Scaffold a full-stack TypeScript REST endpoint + React UI hook with strict input sanitization and error states.',
  },
];

const TOOLING_MODES: Array<{ id: VibeToolingMode; label: string }> = [
  { id: 'implement', label: 'Implement' },
  { id: 'architect', label: 'Architect' },
  { id: 'debug', label: 'Debug & Fix' },
  { id: 'refactor', label: 'Refactor' },
  { id: 'test', label: 'Write Tests' },
];

export function VibeCodeView({ state, onStateChange, onNavigate }: VibeCodeViewProps) {
  const freeModels = state.updateState?.freeModels ?? [];
  const [selectedModel, setSelectedModel] = useState<string>(
    freeModels[0]?.id || 'gemini-4-hydrogen'
  );
  const [languageStack, setLanguageStack] = useState<VibeLanguageStack>('python');
  const [toolingMode, setToolingMode] = useState<VibeToolingMode>('implement');
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [syncingModels, setSyncingModels] = useState(false);
  const [activeRunId, setActiveRunId] = useState<string>(state.vibeCodeRuns?.[0]?.id || '');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const textFiles = useMemo(
    () => state.files.filter((f) => f.kind === 'file' && !f.dataUrl),
    [state.files]
  );

  const enabledSkills = useMemo(
    () => state.skills.filter((s) => s.enabled),
    [state.skills]
  );

  const connectedMcp = useMemo(
    () => state.mcpServers.filter((m) => m.status === 'connected'),
    [state.mcpServers]
  );

  const runs = state.vibeCodeRuns ?? [];
  const activeRun: VibeCodeRun | undefined =
    runs.find((r) => r.id === activeRunId) || runs[0];

  const toggleFile = (id: string) => {
    setSelectedFileIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSyncFreeModels = async () => {
    setSyncingModels(true);
    setErrorMsg(null);
    try {
      const { state: next, updateState } = await samayApi.checkDailyUpdates(true);
      onStateChange(next);
      setFeedback(
        `Synced ${updateState.freeModels.length} free models (v${updateState.appVersion}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync free model catalog.');
    } finally {
      setSyncingModels(false);
    }
  };

  const handleRunVibeCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || running) return;
    setRunning(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      const { run, state: next } = await samayApi.runVibeCode({
        prompt: prompt.trim(),
        targetFileIds: selectedFileIds,
        modelId: selectedModel,
        languageStack,
        toolingMode,
      });
      onStateChange(next);
      setActiveRunId(run.id);
      setPrompt('');
      setFeedback(`Agent drafted ${run.proposedChanges.length} file change(s). Review & apply below.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Vibe coding agent run failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleApplyRun = async (runId: string) => {
    setApplyingId(runId);
    setErrorMsg(null);
    try {
      const { appliedCount, state: next } = await samayApi.applyVibeCodeRun(runId);
      onStateChange(next);
      setFeedback(`Applied ${appliedCount} file(s) directly to your Workspace Files.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to apply code changes.');
    } finally {
      setApplyingId(null);
    }
  };

  const lastCheckedLabel = state.updateState?.lastCheckedAt
    ? new Date(state.updateState.lastCheckedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Not checked yet';

  return (
    <div className="min-h-full p-2 sm:p-4 max-w-7xl mx-auto space-y-4">
      {/* Compact Studio Header + Daily Free Model Sync Bar */}
      <div className="samay-glass rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-2xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shrink-0">
            <Terminal className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-emerald-50">
                Vibe Coding Studio
              </h1>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                100% Free & Open-Source
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-200/70 truncate">
              Antigravity / OpenCode agentic workflow with Skills, MCP tools & direct workspace writes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="Select free open-source coding model"
            className="rounded-xl samay-card px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-emerald-100 focus:outline-none max-w-[230px]"
          >
            {freeModels.map((m) => (
              <option key={m.id} value={m.id} className="bg-white dark:bg-[#071D15]">
                {m.name} · {m.provider}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleSyncFreeModels()}
            disabled={syncingModels}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl samay-card text-xs font-semibold text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40 cursor-pointer disabled:opacity-50"
            title={state.updateState?.notes || 'Sync daily free models & updates'}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingModels ? 'animate-spin' : ''}`} />
            <span>Daily Sync ({freeModels.length})</span>
          </button>
        </div>
      </div>

      {/* Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-emerald-200/70">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <Cpu className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
            <span>Zero paid models · Auto-checks daily</span>
          </span>
          <span>Last sync: {lastCheckedLabel}</span>
          <span>SAMAY v{state.updateState?.appVersion || '2.4.0'}</span>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('files')}
          className="inline-flex items-center gap-1 font-semibold text-[#1D63DC] dark:text-emerald-300 hover:underline cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Open Workspace Files</span>
        </button>
      </div>

      {(feedback || errorMsg) && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs font-medium border ${
            errorMsg
              ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
              : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {errorMsg || feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Context Rail: Workspace Files, Active Skills & MCP Servers */}
        <aside className="lg:col-span-4 space-y-3">
          <div className="samay-glass rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-emerald-50">
                <FileCode2 className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
                <span>Context Files ({selectedFileIds.length || 'Auto'})</span>
              </div>
              {selectedFileIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedFileIds([])}
                  className="text-[11px] text-slate-500 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {textFiles.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-emerald-200/65">
                  No text files yet. Vibe agent will create new files in /vibe-code.
                </p>
              ) : (
                textFiles.map((file) => {
                  const checked = selectedFileIds.includes(file.id);
                  return (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => toggleFile(file.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left text-xs transition-all cursor-pointer ${
                        checked
                          ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 font-semibold'
                          : 'samay-card text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40'
                      }`}
                    >
                      <span className="truncate">{file.name}</span>
                      <span className="text-[10px] font-mono opacity-75 shrink-0">
                        {file.language || 'text'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Skills & MCP Harness Summary */}
          <div className="samay-glass rounded-3xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-emerald-50">
                <Wrench className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
                <span>Active Skills & MCP</span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('skills')}
                className="text-[11px] font-semibold text-[#1D63DC] dark:text-emerald-300 hover:underline cursor-pointer"
              >
                Manage
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
                Skills injected ({enabledSkills.length}):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {enabledSkills.slice(0, 5).map((s) => (
                  <span
                    key={s.id}
                    className="px-2 py-1 rounded-lg samay-card text-[11px] text-slate-700 dark:text-emerald-100"
                  >
                    {s.name}
                  </span>
                ))}
              </div>

              <div className="text-[11px] font-medium text-slate-500 dark:text-emerald-200/70 pt-1">
                Connected MCP Servers ({connectedMcp.length}):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {connectedMcp.map((m) => (
                  <span
                    key={m.id}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg samay-card text-[11px] text-slate-700 dark:text-emerald-100"
                  >
                    <ShieldCheck className="w-3 h-3 text-emerald-500" />
                    <span>{m.name}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Free Models Directory Preview */}
          <div className="samay-glass rounded-3xl p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-emerald-50">
              <Layers className="w-4 h-4 text-sky-600 dark:text-emerald-400" />
              <span>Synced Free Models ({freeModels.length})</span>
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {freeModels.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedModel(m.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-xl text-[11px] transition-all cursor-pointer ${
                    selectedModel === m.id
                      ? 'bg-[#0E3A5D]/12 dark:bg-emerald-500/20 border border-sky-400/40 dark:border-emerald-400/40'
                      : 'samay-card'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-emerald-50 truncate">
                      {m.name}
                    </span>
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-300 shrink-0">
                      FREE
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-emerald-200/65 truncate">
                    {m.provider} · {Math.round(m.contextLength / 1000)}k ctx
                  </div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Right Main Agentic Coding Workbench */}
        <section className="lg:col-span-8 space-y-4">
          {/* Pro Multi-Language Stack & Tooling Bar */}
          <div className="samay-glass rounded-3xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                Language Stack & Pro Engineering Mode
              </span>
              <div className="flex flex-wrap gap-1">
                {TOOLING_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setToolingMode(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      toolingMode === m.id
                        ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                        : 'samay-card text-slate-600 dark:text-emerald-200/80 hover:text-slate-950 dark:hover:text-emerald-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {LANGUAGE_STACKS.map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => setLanguageStack(lang.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    languageStack === lang.id
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-sm'
                      : 'samay-card text-slate-700 dark:text-emerald-100 hover:border-sky-300 dark:hover:border-emerald-400/40'
                  }`}
                >
                  <span>{lang.label}</span>
                  <span className="text-[10px] font-mono opacity-70">{lang.ext}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Prompt Composer */}
          <form onSubmit={handleRunVibeCode} className="samay-glass rounded-3xl p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 mt-1 text-sky-600 dark:text-emerald-400 shrink-0" />
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                placeholder={`Describe what to ${toolingMode} in ${
                  LANGUAGE_STACKS.find((l) => l.id === languageStack)?.label || 'your stack'
                } across workspace files...`}
                className="w-full resize-none bg-transparent text-sm text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 dark:placeholder:text-emerald-200/45 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-emerald-400/15">
              <button
                type="button"
                onClick={() => {
                  const found = LANGUAGE_STACKS.find((l) => l.id === languageStack);
                  if (found) setPrompt(found.templatePrompt);
                }}
                className="px-2.5 py-1 rounded-lg samay-card text-[11px] font-medium text-slate-600 dark:text-emerald-200/80 hover:text-slate-950 dark:hover:text-emerald-50 cursor-pointer"
              >
                Load {LANGUAGE_STACKS.find((l) => l.id === languageStack)?.label} Pro Starter
              </button>

              <button
                type="submit"
                disabled={running || !prompt.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-45 cursor-pointer"
              >
                {running ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Coding ({languageStack.toUpperCase()})...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Run Vibe Agent</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Past Runs Strip */}
          {runs.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {runs.slice(0, 6).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setActiveRunId(r.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                    activeRun?.id === r.id
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 font-semibold'
                      : 'samay-card text-slate-700 dark:text-emerald-100'
                  }`}
                >
                  {r.prompt.slice(0, 34)}
                  {r.prompt.length > 34 ? '…' : ''}
                </button>
              ))}
            </div>
          )}

          {/* Active Run Output: Plan + Proposed Code Changes + Apply */}
          {activeRun ? (
            <div className="samay-glass rounded-3xl p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono px-2 py-0.5 rounded-lg samay-card text-sky-700 dark:text-emerald-300">
                      {activeRun.modelUsed}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-emerald-200/65">
                      {new Date(activeRun.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-emerald-50">
                    {activeRun.prompt}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-emerald-100/80 leading-relaxed">
                    {activeRun.summary}
                  </p>
                </div>

                {activeRun.proposedChanges.length > 0 && (
                  <button
                    type="button"
                    disabled={activeRun.applied || applyingId === activeRun.id}
                    onClick={() => void handleApplyRun(activeRun.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer transition-all ${
                      activeRun.applied
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 cursor-default'
                        : 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95'
                    }`}
                  >
                    {applyingId === activeRun.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : activeRun.applied ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {activeRun.applied
                        ? 'Applied to Workspace'
                        : `Apply ${activeRun.proposedChanges.length} Change(s)`}
                    </span>
                  </button>
                )}
              </div>

              {/* Execution Plan */}
              {activeRun.plan.length > 0 && (
                <div className="rounded-2xl samay-card p-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                    Agentic Plan
                  </div>
                  <ol className="space-y-1 text-xs text-slate-700 dark:text-emerald-100/85 list-decimal list-inside">
                    {activeRun.plan.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Proposed File Diffs / Code Cards */}
              <div className="space-y-3">
                {activeRun.proposedChanges.map((change, idx) => (
                  <div
                    key={`${change.path}-${idx}`}
                    className="rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 overflow-hidden bg-slate-950 text-slate-100"
                  >
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-900/90 border-b border-slate-800">
                      <div className="flex items-center gap-2 min-w-0">
                        <Code2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="font-mono text-xs font-semibold truncate">
                          {change.path}
                        </span>
                        <span
                          className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded ${
                            change.action === 'create'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {change.action}
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400 truncate max-w-[45%]">
                        {change.reason}
                      </span>
                    </div>
                    <pre className="p-3.5 text-xs font-mono overflow-x-auto max-h-72 leading-relaxed text-emerald-100/95">
                      <code>{change.content}</code>
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="samay-glass rounded-3xl p-8 text-center space-y-2">
              <Terminal className="w-8 h-8 mx-auto text-sky-600 dark:text-emerald-400 opacity-80" />
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Ready for Open-Source Vibe Coding
              </h3>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70 max-w-md mx-auto">
                Select any workspace files on the left or describe a brand-new feature above. SAMAY
                will plan, generate clean runnable code using free models, and let you apply changes
                in one click.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
