import { Layers, ShieldAlert, X } from 'lucide-react';
import type { NavSection, SamayState } from '../../shared/types';

interface ContextSidebarProps {
  state: SamayState;
  lastRetrievedMemories: string[];
  onSelectProject: (projectId: string) => void;
  onNavigate: (section: NavSection) => void;
  onClose: () => void;
}

export function ContextSidebar({
  state,
  lastRetrievedMemories,
  onSelectProject,
  onNavigate,
  onClose,
}: ContextSidebarProps) {
  const activeProject = state.projects.find((p) => p.id === state.activeProjectId) ?? null;
  const enabledSkills = state.skills.filter((s) => s.enabled);
  const pinnedMemories = state.memories.filter((m) => m.pinned);
  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');

  const estimatedUsedTokens =
    650 + enabledSkills.length * 140 + pinnedMemories.length * 95 + (activeProject ? 180 : 0);
  const budgetPct = Math.min(
    100,
    Math.round((estimatedUsedTokens / Math.max(1000, state.settings.contextTokenBudget)) * 100)
  );

  return (
    <aside className="w-72 shrink-0 samay-glass rounded-3xl flex flex-col h-full overflow-y-auto">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/70 dark:border-emerald-400/15">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
          <Layers className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
          <span>Context Assembly</span>
        </div>
        <button
          onClick={onClose}
          aria-label="Hide context panel"
          className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200 rounded"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-6 text-sm">
        {/* Active Project Selector */}
        <section className="space-y-2">
          <div className="text-xs font-medium text-slate-500 dark:text-emerald-200/70">
            Active Project
          </div>
          <select
            value={state.activeProjectId ?? ''}
            onChange={(e) => onSelectProject(e.target.value)}
            aria-label="Select active project"
            className="w-full rounded-xl border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811]/80 px-3 py-2 text-sm text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 dark:focus:ring-emerald-400/30"
          >
            {state.projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-white dark:bg-[#051811]">
                {p.name}
              </option>
            ))}
          </select>
          {activeProject && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {activeProject.goal}
            </p>
          )}
        </section>

        {/* Context Token Budget */}
        <section className="pt-5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-zinc-500 dark:text-zinc-400">Context Budget</span>
            <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
              {estimatedUsedTokens.toLocaleString()} / {state.settings.contextTokenBudget.toLocaleString()}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-200"
              style={{ width: `${Math.max(4, budgetPct)}%` }}
            />
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Selective retrieval active — only pinned & relevant memories enter each prompt.
          </p>
        </section>

        {/* Retrieved / Pinned Memories */}
        <section className="pt-5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {lastRetrievedMemories.length > 0 ? 'Retrieved for Last Turn' : 'Pinned Memory'}
            </span>
            <button
              onClick={() => onNavigate('memory')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Manage
            </button>
          </div>
          <ul className="space-y-2">
            {(lastRetrievedMemories.length > 0
              ? lastRetrievedMemories
              : pinnedMemories.map((m) => m.title)
            )
              .slice(0, 5)
              .map((title, idx) => (
                <li
                  key={`${title}-${idx}`}
                  className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug"
                >
                  {title}
                </li>
              ))}
          </ul>
        </section>

        {/* Active Portable Skills */}
        <section className="pt-5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Enabled Skills ({enabledSkills.length})
            </span>
            <button
              onClick={() => onNavigate('skills')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
            >
              Configure
            </button>
          </div>
          <div className="space-y-1.5">
            {enabledSkills.map((skill) => (
              <div
                key={skill.id}
                className="flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300"
              >
                <span className="truncate">{skill.name}</span>
                <span className="font-mono text-[11px] text-zinc-400 shrink-0 ml-2">
                  v{skill.version}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Pending Human Approvals */}
        {pendingApprovals.length > 0 && (
          <section className="pt-5 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>Pending Approvals ({pendingApprovals.length})</span>
            </div>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {pendingApprovals[0].actionTitle}
            </p>
            <button
              onClick={() => onNavigate('automation')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Review approval queue
            </button>
          </section>
        )}
      </div>
    </aside>
  );
}
