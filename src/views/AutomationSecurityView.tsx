import { useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  ExternalLink,
  Laptop,
  Loader2,
  Play,
  Plus,
  Radio,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type { SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';
import {
  getLiveSchedulerEnabled,
  getNotificationPermission,
  requestNotificationPermission,
  sendBrowserNotification,
  setLiveSchedulerEnabled,
} from '../lib/notifications';
import { MarkdownView } from '../components/MarkdownView';
import { useToast } from '../components/ToastProvider';

interface AutomationSecurityViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const INTERVAL_PRESETS = [
  { minutes: 15, label: 'Every 15 min' },
  { minutes: 30, label: 'Every 30 min' },
  { minutes: 60, label: 'Every 1 hour' },
  { minutes: 360, label: 'Every 6 hours' },
  { minutes: 1440, label: 'Daily (24h)' },
];

export function AutomationSecurityView({
  state,
  onStateChange,
}: AutomationSecurityViewProps) {
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveScheduler, setLiveScheduler] = useState<boolean>(() => getLiveSchedulerEnabled());
  const [notifPerm, setNotifPerm] = useState(getNotificationPermission());

  // Custom workflow composer
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newInterval, setNewInterval] = useState(60);
  const [newPrompt, setNewPrompt] = useState('');
  const [creating, setCreating] = useState(false);

  const { notify } = useToast();

  const handleToggleScheduler = () => {
    const nextVal = !liveScheduler;
    setLiveScheduler(nextVal);
    setLiveSchedulerEnabled(nextVal);
    notify({
      tone: nextVal ? 'success' : 'info',
      title: nextVal ? 'Live Auto-Scheduler Active' : 'Live Auto-Scheduler Paused',
      description: nextVal
        ? 'Enabled workflows will automatically run on their interval while SAMAY is open.'
        : 'Workflows will wait for manual runs.',
    });
  };

  const handleEnableBrowserAlerts = async () => {
    const result = await requestNotificationPermission();
    setNotifPerm(result);
    if (result === 'granted') {
      sendBrowserNotification('SAMAY Alerts Active', {
        body: 'You will receive browser alerts when workflows or reminders complete.',
        tag: 'samay-notif-ready',
      });
      notify({
        tone: 'success',
        title: 'Browser Notifications Enabled',
        description: 'Reminders and completed workflows will push real OS/browser alerts.',
      });
    } else if (result === 'denied') {
      notify({
        tone: 'warning',
        title: 'Notifications Blocked',
        description: 'Allow notifications in your browser address bar to enable OS alerts.',
      });
    }
  };

  const handleCreateJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPrompt.trim() || creating) return;
    setCreating(true);
    setErrorMsg(null);
    try {
      const preset = INTERVAL_PRESETS.find((p) => p.minutes === newInterval);
      const { job, state: next } = await samayApi.createAutomation({
        name: newName.trim(),
        schedule: preset?.label || `Every ${newInterval}m`,
        intervalMinutes: newInterval,
        prompt: newPrompt.trim(),
      });
      onStateChange(next);
      setNewName('');
      setNewPrompt('');
      setShowNewForm(false);
      notify({
        tone: 'success',
        title: 'Workflow Scheduled',
        description: `"${job.name}" added (${job.schedule}).`,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create workflow.');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteJob = async (id: string, name: string) => {
    try {
      const { state: next } = await samayApi.deleteAutomation(id);
      onStateChange(next);
      notify({ tone: 'info', title: 'Workflow Removed', description: `"${name}" deleted.` });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete workflow.');
    }
  };

  const handleRunJob = async (id: string, name: string) => {
    setRunningJobId(id);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.runAutomation(id);
      onStateChange(next);
      notify({
        tone: 'success',
        title: `Workflow Completed: ${name}`,
        description: 'Grounded report saved to workflow output & audit trail.',
      });
      sendBrowserNotification(`SAMAY Workflow Done: ${name}`, {
        body: 'Your scheduled AI workflow finished executing. Open SAMAY to read the summary.',
        tag: `auto-${id}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Automation run failed.';
      setErrorMsg(msg);
      notify({ tone: 'error', title: 'Workflow Failed', description: msg });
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
    notify({
      tone: decision === 'approved' ? 'success' : 'warning',
      title: decision === 'approved' ? 'Action Approved Once' : 'Action Denied',
      description: 'Recorded in SAMAY immutable security audit log.',
    });
  };

  const pendingApprovals = state.approvals.filter((a) => a.status === 'pending');
  const enabledCount = state.automations.filter((a) => a.enabled).length;

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5 sm:py-7 space-y-8">
      {/* Header + Live Scheduler & Notifications Bar */}
      <div className="samay-glass rounded-3xl p-4 sm:p-5 border border-slate-200/75 dark:border-emerald-400/15 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-950 dark:text-emerald-50">
            Automation, Alerts &amp; Security
          </h1>
          <p className="text-xs text-slate-500 dark:text-emerald-200/70 max-w-2xl">
            Proactive AI workflows, real browser notifications, explicit human approval gates, and an immutable execution audit trail.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleScheduler}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              liveScheduler
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                : 'samay-card text-slate-700 dark:text-emerald-100 border-slate-200/80 dark:border-emerald-400/20'
            }`}
          >
            <Radio className={`w-3.5 h-3.5 ${liveScheduler ? 'animate-pulse text-emerald-500' : ''}`} />
            <span>{liveScheduler ? `Live Scheduler: On (${enabledCount})` : 'Live Scheduler: Off'}</span>
          </button>

          <button
            type="button"
            disabled={notifPerm === 'granted' || notifPerm === 'unsupported'}
            onClick={() => void handleEnableBrowserAlerts()}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              notifPerm === 'granted'
                ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 cursor-default'
                : 'bg-[#0E3A5D] text-white border-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 dark:border-emerald-400 hover:opacity-95'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>
              {notifPerm === 'granted'
                ? 'Browser Alerts Active'
                : notifPerm === 'unsupported'
                ? 'Alerts Unsupported'
                : 'Enable Browser Alerts'}
            </span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Proactive Scheduled Workflows */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
              Scheduled Workflows ({state.automations.length})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 cursor-pointer"
          >
            {showNewForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{showNewForm ? 'Cancel' : 'New Workflow'}</span>
          </button>
        </div>

        {/* Inline New Workflow Composer */}
        {showNewForm && (
          <form
            onSubmit={handleCreateJob}
            className="samay-glass rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-emerald-400/20 space-y-3.5"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-emerald-100">
                  Workflow Name
                </label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Morning Tech & Nepal Startup Digest"
                  required
                  maxLength={140}
                  className="w-full min-h-[42px] rounded-xl samay-card px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-emerald-100">
                  Run Interval
                </label>
                <select
                  value={newInterval}
                  onChange={(e) => setNewInterval(Number(e.target.value))}
                  className="w-full min-h-[42px] rounded-xl samay-card px-3 py-2 text-xs text-slate-900 dark:text-emerald-50"
                >
                  {INTERVAL_PRESETS.map((p) => (
                    <option key={p.minutes} value={p.minutes} className="bg-white dark:bg-[#051811]">
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-emerald-100">
                Agent Prompt
              </label>
              <textarea
                rows={3}
                value={newPrompt}
                onChange={(e) => setNewPrompt(e.target.value)}
                placeholder="Describe what SAMAY should research, summarize, or monitor each time this workflow runs..."
                required
                maxLength={2000}
                className="w-full rounded-xl samay-card px-3 py-2.5 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-600 dark:text-emerald-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !newName.trim() || !newPrompt.trim()}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-50 cursor-pointer"
              >
                {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>Save Scheduled Workflow</span>
              </button>
            </div>
          </form>
        )}

        <div className="space-y-3.5">
          {state.automations.map((job) => {
            const isRunning = runningJobId === job.id;
            return (
              <div
                key={job.id}
                className="samay-glass rounded-2xl border border-slate-200/75 dark:border-emerald-400/15 p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                        {job.name}
                      </h3>
                      <span className="text-xs font-mono text-slate-500 dark:text-emerald-300/75">
                        · {job.schedule} · {job.enabled ? 'Enabled' : 'Paused'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-emerald-200/75 max-w-3xl leading-relaxed">
                      {job.prompt}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleJob(job.id, job.enabled)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:border-slate-300 dark:hover:border-emerald-400/40 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {job.enabled ? 'Pause' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRunJob(job.id, job.name)}
                      disabled={isRunning}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 transition-opacity whitespace-nowrap cursor-pointer"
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
                    <button
                      type="button"
                      onClick={() => void handleDeleteJob(job.id, job.name)}
                      aria-label={`Delete workflow ${job.name}`}
                      title="Delete workflow"
                      className="min-w-[38px] min-h-[38px] rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {job.lastOutput && (
                  <div className="pt-4 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-3">
                    <div className="text-xs text-slate-500 dark:text-emerald-300/70 font-mono tabular-nums">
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
                            className="inline-flex items-center gap-1 text-[#1D63DC] dark:text-emerald-300 hover:underline"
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
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-slate-200/70 dark:border-emerald-400/15">
        {/* Approval Queue */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
              Human Approval Queue ({pendingApprovals.length} pending)
            </h2>
          </div>

          {state.approvals.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-emerald-200/70">
              No approval requests recorded.
            </p>
          ) : (
            <div className="space-y-3">
              {state.approvals.map((item) => (
                <div
                  key={item.id}
                  className="samay-glass rounded-2xl border border-slate-200/75 dark:border-emerald-400/15 p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
                        {item.actionTitle}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-emerald-200/70">
                        {item.requestedByAgent} · {item.toolName} ·{' '}
                        <span className="capitalize font-semibold text-amber-600 dark:text-amber-300">
                          {item.riskLevel} risk
                        </span>
                      </div>
                    </div>
                    {item.status !== 'pending' && (
                      <span
                        className={`text-xs font-semibold capitalize shrink-0 ${
                          item.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {item.status}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 dark:text-emerald-200/75">
                    {item.rationale}
                  </p>

                  <pre className="p-2.5 rounded-xl bg-slate-950/90 text-emerald-100 border border-slate-800 font-mono text-[11px] overflow-x-auto">
                    {item.commandPreview}
                  </pre>

                  {item.status === 'pending' && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => void handleDecision(item.id, 'denied')}
                        className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Deny</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecision(item.id, 'approved')}
                        className="min-h-[38px] inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-opacity cursor-pointer"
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
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
            Device Nodes
          </h2>
          <div className="samay-glass rounded-2xl border border-slate-200/75 dark:border-emerald-400/15 divide-y divide-slate-200/70 dark:divide-emerald-400/15 px-4">
            {state.devices.map((dev) => (
              <div key={dev.id} className="py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
                    {dev.platform.includes('Android') || dev.platform.includes('iOS') ? (
                      <Smartphone className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400 shrink-0" />
                    ) : (
                      <Laptop className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400 shrink-0" />
                    )}
                    <span>{dev.name}</span>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize shrink-0 ${
                      dev.status === 'online'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-emerald-200/60'
                    }`}
                  >
                    {dev.status}
                  </span>
                </div>
                <div className="text-xs text-slate-500 dark:text-emerald-200/70">
                  {dev.transport}
                </div>
                <div className="text-[11px] text-slate-400 dark:text-emerald-300/60">
                  Policy: {dev.permissionsMode.replace('_', ' ')} · {dev.capabilities.join(', ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Immutable Audit Log */}
      <section className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-emerald-400/15">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
            Security &amp; Execution Audit Log
          </h2>
        </div>

        <div className="samay-glass rounded-2xl border border-slate-200/75 dark:border-emerald-400/15 overflow-x-auto px-4 py-2">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200/75 dark:border-emerald-400/15 text-slate-500 dark:text-emerald-300/75">
                <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                <th className="py-2.5 pr-4 font-medium">Actor</th>
                <th className="py-2.5 pr-4 font-medium">Action</th>
                <th className="py-2.5 pr-4 font-medium">Risk</th>
                <th className="py-2.5 text-right font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-emerald-400/10">
              {state.auditLogs.slice(0, 15).map((log) => (
                <tr key={log.id} className="hover:bg-slate-900/[0.03] dark:hover:bg-emerald-400/[0.04]">
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-500 dark:text-emerald-200/70 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </td>
                  <td className="py-2.5 pr-4 font-semibold text-slate-800 dark:text-emerald-100 whitespace-nowrap">
                    {log.actor}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-700 dark:text-emerald-100/90">
                    <div>{log.action}</div>
                    <div className="text-[11px] text-slate-400 dark:text-emerald-200/60 truncate max-w-md">
                      {log.detail}
                    </div>
                  </td>
                  <td className="py-2.5 pr-4 capitalize whitespace-nowrap">
                    <span
                      className={
                        log.riskLevel === 'critical' || log.riskLevel === 'high'
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : log.riskLevel === 'medium'
                          ? 'text-amber-600 dark:text-amber-300 font-semibold'
                          : 'text-slate-500 dark:text-emerald-200/70'
                      }
                    >
                      {log.riskLevel}
                    </span>
                  </td>
                  <td className="py-2.5 text-right capitalize font-semibold whitespace-nowrap">
                    <span
                      className={
                        log.outcome === 'blocked' || log.outcome === 'error'
                          ? 'text-rose-600 dark:text-rose-400'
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
