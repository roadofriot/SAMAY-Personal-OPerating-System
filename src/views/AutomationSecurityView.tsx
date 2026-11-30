import { useState } from 'react';
import {
  Check,
  ExternalLink,
  Laptop,
  Loader2,
  Play,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';
import { MarkdownView } from '../components/MarkdownView';

interface AutomationSecurityViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

export function AutomationSecurityView({
  state,
  onStateChange,
}: AutomationSecurityViewProps) {
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRunJob = async (id: string) => {
    setRunningJobId(id);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.runAutomation(id);
      onStateChange(next);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Automation run failed.');
    } finally {
      setRunningJobId(null);
    }
  };

  const handleToggleJob = async (id: string, enabled: boolean) => {
    const { state: next } = await samayApi.toggleAutomation(id, !enabled);
    onStateChange(next);
  };

  const handleDecision = async (id: string, decision: 'approved' | 'denied') => {
    const { state: next } = await samayApi.decideApproval(id, decision);
    onStateChange(next);
  };

  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-12">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Automation, Devices & Security
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-2xl">
          Proactive scheduled workflows, explicit human approval gates for elevated actions, cross-platform device nodes, and an immutable audit trail.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Proactive Scheduled Workflows */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
          Scheduled Workflows
        </h2>
        <div className="space-y-4">
          {state.automations.map((job) => {
            const isRunning = runningJobId === job.id;
            return (
              <div
                key={job.id}
                className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {job.name}
                      </h3>
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">
                        · {job.schedule} · {job.enabled ? 'Enabled' : 'Paused'}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-3xl leading-relaxed">
                      {job.prompt}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => void handleToggleJob(job.id, job.enabled)}
                      className="px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                    >
                      {job.enabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      onClick={() => void handleRunJob(job.id)}
                      disabled={isRunning}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      {isRunning ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Running...</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" />
                          <span>Run Now</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {job.lastOutput && (
                  <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                      Last output · {job.lastRunAt ? new Date(job.lastRunAt).toLocaleString() : ''}
                    </div>
                    <div className="text-sm">
                      <MarkdownView content={job.lastOutput} />
                    </div>
                    {job.citations && job.citations.length > 0 && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        {job.citations.slice(0, 5).map((c) => (
                          <a
                            key={c.uri}
                            href={c.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <span>{c.title}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Human Approval Queue + Device Nodes */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6 border-t border-zinc-200 dark:border-zinc-800">
        {/* Approval Queue */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Human Approval Queue ({pendingApprovals.length} pending)
            </h2>
          </div>

          {state.approvals.length === 0 ? (
            <p className="text-xs text-zinc-500">No approval requests recorded.</p>
          ) : (
            <div className="space-y-3">
              {state.approvals.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {item.actionTitle}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {item.requestedByAgent} · {item.toolName} ·{' '}
                        <span className="capitalize font-medium text-amber-700 dark:text-amber-400">
                          {item.riskLevel} risk
                        </span>
                      </div>
                    </div>
                    {item.status !== 'pending' && (
                      <span
                        className={`text-xs font-medium capitalize shrink-0 ${
                          item.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {item.status}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {item.rationale}
                  </p>

                  <pre className="p-2.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0D0F15] border border-zinc-200 dark:border-zinc-800 font-mono text-[11px] text-zinc-700 dark:text-zinc-300 overflow-x-auto">
                    {item.commandPreview}
                  </pre>

                  {item.status === 'pending' && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        onClick={() => void handleDecision(item.id, 'denied')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Deny</span>
                      </button>
                      <button
                        onClick={() => void handleDecision(item.id, 'approved')}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve Once</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Connected Cross-Platform Device Nodes */}
        <div className="lg:col-span-5 space-y-4">
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Device Nodes
          </h2>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-y border-zinc-200 dark:border-zinc-800">
            {state.devices.map((dev) => (
              <div key={dev.id} className="py-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {dev.platform.includes('Android') || dev.platform.includes('iOS') ? (
                      <Smartphone className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <Laptop className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                    <span>{dev.name}</span>
                  </div>
                  <span
                    className={`text-xs font-medium capitalize shrink-0 ${
                      dev.status === 'online'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {dev.status}
                  </span>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  {dev.transport}
                </div>
                <div className="text-xs text-zinc-400 dark:text-zinc-500">
                  Policy: {dev.permissionsMode.replace('_', ' ')} · {dev.capabilities.join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Immutable Audit Log */}
      <section className="space-y-3 pt-6 border-t border-zinc-200 dark:border-zinc-800">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-zinc-500" />
          <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Security & Execution Audit Log
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                <th className="py-2.5 pr-4 font-medium">Actor</th>
                <th className="py-2.5 pr-4 font-medium">Action</th>
                <th className="py-2.5 pr-4 font-medium">Risk</th>
                <th className="py-2.5 text-right font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
              {state.auditLogs.slice(0, 15).map((log) => (
                <tr key={log.id} className="hover:bg-zinc-100/50 dark:hover:bg-zinc-800/30">
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="py-2.5 pr-4 font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                    {log.actor}
                  </td>
                  <td className="py-2.5 pr-4 text-zinc-700 dark:text-zinc-300">
                    <div>{log.action}</div>
                    <div className="text-[11px] text-zinc-400 truncate max-w-md">
                      {log.detail}
                    </div>
                  </td>
                  <td className="py-2.5 pr-4 capitalize whitespace-nowrap">
                    <span
                      className={
                        log.riskLevel === 'critical' || log.riskLevel === 'high'
                          ? 'text-red-600 dark:text-red-400 font-medium'
                          : log.riskLevel === 'medium'
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-zinc-500'
                      }
                    >
                      {log.riskLevel}
                    </span>
                  </td>
                  <td className="py-2.5 text-right capitalize font-medium whitespace-nowrap">
                    <span
                      className={
                        log.outcome === 'blocked' || log.outcome === 'error'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }
                    >
                      {log.outcome}
                    </span>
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
