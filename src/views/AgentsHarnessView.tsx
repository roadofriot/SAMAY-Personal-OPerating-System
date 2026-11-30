import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Loader2,
  Play,
  XCircle,
} from 'lucide-react';
import type { HarnessRun, SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';
import { MarkdownView } from '../components/MarkdownView';

interface AgentsHarnessViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const SAMPLE_OBJECTIVES = [
  'Research modern AI learning technologies, compare 4 notable platforms, and outline a concise executive presentation.',
  'Design the Phase 1 security permission boundaries and local execution sandbox for SAMAY on a modest Linux laptop.',
  'Compare LangGraph vs PydanticAI for stateful multi-agent checkpointing and recommend a pragmatic hybrid pattern.',
];

const HARNESS_STAGES = [
  'Context',
  'Intent & Plan',
  'Permissions',
  'Parallel Execution',
  'Verification',
  'Memory Save',
];

export function AgentsHarnessView({ state, onStateChange }: AgentsHarnessViewProps) {
  const specialistAgents = state.agents.filter(
    (a) => a.id !== 'agent-orchestrator' && a.id !== 'agent-security'
  );
  const [objective, setObjective] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([
    'agent-research',
    'agent-coding',
    'agent-business',
  ]);
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    state.harnessRuns[0]?.id ?? null
  );
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  const activeRun: HarnessRun | undefined =
    state.harnessRuns.find((r) => r.id === selectedRunId) ?? state.harnessRuns[0];

  const toggleAgent = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      if (prev.length >= state.settings.maxConcurrentAgents) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!objective.trim() || running) return;
    setRunning(true);
    setErrorMsg(null);
    try {
      const { run, state: next } = await samayApi.runOrchestration(
        objective.trim(),
        selectedIds
      );
      onStateChange(next);
      setSelectedRunId(run.id);
      setObjective('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Orchestration failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
      {/* Header */}
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Agents & Execution Harness
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-2xl">
          Delegate complex multi-step objectives to the SAMAY Agent Council. Every run passes through context assembly, structured planning, permission checks, bounded parallel execution, and independent verification.
        </p>
      </div>

      {/* Harness Lifecycle Ribbon */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 py-3 border-y border-zinc-200 dark:border-zinc-800">
        {HARNESS_STAGES.map((label, idx) => (
          <div key={label} className="flex items-center gap-2 text-xs">
            <span className="font-mono tabular-nums text-zinc-400">
              0{idx + 1}.
            </span>
            <span className="font-medium text-zinc-800 dark:text-zinc-200 truncate">
              {label}
            </span>
          </div>
        ))}
      </div>

      {/* Launch Orchestration Form */}
      <section className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-6 space-y-5">
        <form onSubmit={handleRun} className="space-y-5">
          <div className="space-y-2">
            <label
              htmlFor="harness-objective"
              className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
            >
              Objective for SAMAY Orchestrator
            </label>
            <textarea
              id="harness-objective"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              rows={3}
              placeholder="Describe the goal, deliverable, and any constraints..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Examples:</span>
              {SAMPLE_OBJECTIVES.map((sample, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setObjective(sample)}
                  className="text-left text-blue-600 dark:text-blue-400 hover:underline truncate max-w-xs"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Select Parallel Specialists ({selectedIds.length} / {state.settings.maxConcurrentAgents} max concurrency)
              </span>
              <span className="text-zinc-400">
                Orchestrator & Security Reviewer attach automatically
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {specialistAgents.map((agent) => {
                const active = selectedIds.includes(agent.id);
                return (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => toggleAgent(agent.id)}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      active
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-600/[0.04] dark:bg-blue-500/10'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {agent.name}
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 shrink-0">
                        {active ? 'Selected' : 'Idle'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">
                      {agent.role}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <div className="text-sm text-red-600 dark:text-red-400">{errorMsg}</div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={running || !objective.trim()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Executing parallel graph...</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>Run Agent Harness</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Active / Historical Run Inspector */}
      {activeRun ? (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Trace Steps Column */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Execution Trace
              </h2>
              {state.harnessRuns.length > 1 && (
                <select
                  value={activeRun.id}
                  onChange={(e) => setSelectedRunId(e.target.value)}
                  aria-label="Select previous harness run"
                  className="text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11131A] px-2 py-1 text-zinc-700 dark:text-zinc-300 max-w-[180px]"
                >
                  {state.harnessRuns.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.objective.slice(0, 32)}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-y border-zinc-200 dark:border-zinc-800">
              {activeRun.steps.map((step) => {
                const expanded = Boolean(expandedSteps[step.id]);
                return (
                  <div key={step.id} className="py-3.5 space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSteps((prev) => ({ ...prev, [step.id]: !prev[step.id] }))
                      }
                      className="w-full flex items-start justify-between gap-3 text-left"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {step.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                            {step.title}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            {step.agentName} · {step.stage}
                            {step.durationMs !== undefined ? ` · ${(step.durationMs / 1000).toFixed(2)}s` : ''}
                          </div>
                        </div>
                      </div>
                      {step.output && (
                        <span className="text-zinc-400 shrink-0 mt-0.5">
                          {expanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </span>
                      )}
                    </button>

                    <p className="text-xs text-zinc-600 dark:text-zinc-400 pl-6.5">
                      {step.detail}
                    </p>

                    {expanded && step.output && (
                      <div className="ml-6.5 mt-2 p-3 rounded-lg bg-[#FAFAFA] dark:bg-[#0D0F15] border border-zinc-200 dark:border-zinc-800 text-xs">
                        <MarkdownView content={step.output} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Synthesized Verified Deliverable */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                Verified Deliverable
              </h2>
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                {activeRun.verificationSummary}
              </span>
            </div>

            <div className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-6 space-y-5">
              <div className="pb-4 border-b border-zinc-200 dark:border-zinc-800">
                <div className="text-xs text-zinc-500 dark:text-zinc-400">Objective</div>
                <div className="text-base font-medium text-zinc-900 dark:text-zinc-100 mt-0.5">
                  {activeRun.objective}
                </div>
              </div>

              {activeRun.finalDeliverable && (
                <MarkdownView content={activeRun.finalDeliverable} />
              )}

              {activeRun.citations.length > 0 && (
                <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    Grounded Sources ({activeRun.citations.length})
                  </div>
                  <ul className="space-y-1">
                    {activeRun.citations.map((c) => (
                      <li key={c.uri} className="text-xs">
                        <a
                          href={c.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          <span>{c.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 p-8 text-center space-y-2">
          <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            No multi-agent runs recorded yet
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
            Enter an objective above or pick one of the examples to watch SAMAY plan, execute specialist agents in parallel, verify evidence, and store episodic memory.
          </p>
        </section>
      )}

      {/* Agent Council Roster Table */}
      <section className="space-y-3 pt-4 border-t border-zinc-200 dark:border-zinc-800">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Agent Council Registry
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                <th className="py-2.5 pr-4 font-medium">Agent</th>
                <th className="py-2.5 pr-4 font-medium">Specialty</th>
                <th className="py-2.5 pr-4 font-medium">Model & Depth</th>
                <th className="py-2.5 text-right font-medium">Risk Ceiling</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
              {state.agents.map((a) => (
                <tr key={a.id} className="hover:bg-zinc-100/50 dark:hover:bg-zinc-800/30">
                  <td className="py-3 pr-4 whitespace-nowrap">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">{a.name}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">{a.role}</div>
                  </td>
                  <td className="py-3 pr-4 text-xs text-zinc-600 dark:text-zinc-400 max-w-md">
                    {a.specialty}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                    {a.model} · {a.thinkingLevel.toLowerCase()}
                  </td>
                  <td className="py-3 text-right text-xs font-medium capitalize text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                    {a.riskCeiling}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
