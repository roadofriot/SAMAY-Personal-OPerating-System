import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Trash2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import type {
  ByokConfigSummary,
  ByokKeySummary,
  ByokProvider,
  HybridRoutingSettings,
  ReasoningProfile,
  RoutingPreviewResult,
  SamaySettings,
  SamayState,
} from '../../shared/types';
import { samayApi } from '../lib/api';
import { useToast } from './ToastProvider';

interface ByokRoutingPanelProps {
  state: SamayState;
  draft: SamaySettings;
  onPatchSettings: (patch: Partial<SamaySettings>) => Promise<void>;
  onStateChange: (next: SamayState) => void;
}

const LATEST_GEMINI_OPTIONS: Array<{
  id: string;
  label: string;
  role: string;
  tier: string;
}> = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Flash (Hydrogen)',
    role: 'Fast all-rounder · Multimodal · Search · Up to XHIGH',
    tier: 'Free + Paid',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    role: 'Ultra-low latency · High free quota · Triage & quick chat',
    tier: 'Free Tier',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini 4 Pro (Neon)',
    role: 'Flagship coding, STEM, math & multi-step agents · Up to XHIGH',
    tier: 'Latest Pro',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Deep Reasoning (Carbon)',
    role: 'Deep architecture, proofs, root-cause debug & security audits',
    tier: 'Latest Pro',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Balanced Pro (Argon)',
    role: 'Structured planning & balanced high reasoning',
    tier: 'Latest Pro',
  },
];

const REASONING_PROFILES: Array<{
  id: ReasoningProfile;
  label: string;
  hint: string;
}> = [
  { id: 'adaptive', label: 'Adaptive', hint: 'Matches query complexity automatically' },
  { id: 'fast', label: 'Fast', hint: 'Prioritizes minimal latency (LOW)' },
  { id: 'balanced', label: 'Balanced', hint: 'MEDIUM–HIGH for technical work' },
  { id: 'deep', label: 'Deep (XHIGH)', hint: 'Maximum reasoning on coding & proofs' },
];

const SAMPLE_VALIDATION_QUERIES = [
  'Debug a race condition in React 19 async state updates',
  'Design a fault-tolerant distributed architecture & threat model',
  'Latest open-source coding model benchmarks 2026',
  'नमस्ते, आजको काम प्लान गरौं',
];

function formatContextLength(ctx: number): string {
  if (!ctx) return '64K ctx';
  if (ctx >= 1_000_000) return `${(ctx / 1_000_000).toFixed(ctx % 1_000_000 === 0 ? 0 : 1)}M ctx`;
  return `${Math.round(ctx / 1000)}K ctx`;
}

function getStatusPresentation(key: ByokKeySummary): {
  dotClass: string;
  textClass: string;
  label: string;
} {
  if (!key.enabled) {
    return {
      dotClass: 'bg-slate-400 dark:bg-emerald-200/35',
      textClass: 'text-slate-500 dark:text-emerald-200/50',
      label: 'Paused',
    };
  }
  switch (key.status) {
    case 'valid':
      return {
        dotClass: 'bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-300',
        label: key.lastLatencyMs ? `Valid · ${key.lastLatencyMs}ms` : 'Valid',
      };
    case 'quota_limited':
      return {
        dotClass: 'bg-amber-500',
        textClass: 'text-amber-700 dark:text-amber-300',
        label: 'Quota cooldown (429)',
      };
    case 'invalid':
      return {
        dotClass: 'bg-rose-500',
        textClass: 'text-rose-700 dark:text-rose-300',
        label: 'Invalid key',
      };
    default:
      return {
        dotClass: 'bg-slate-400 dark:bg-emerald-300/50',
        textClass: 'text-slate-500 dark:text-emerald-200/70',
        label: 'Not validated yet',
      };
  }
}

export function ByokRoutingPanel({
  state,
  draft,
  onPatchSettings,
  onStateChange,
}: ByokRoutingPanelProps) {
  const { notify } = useToast();
  const [byok, setByok] = useState<ByokConfigSummary | null>(null);
  const [loadingVault, setLoadingVault] = useState(true);

  // Add key form state
  const [provider, setProvider] = useState<ByokProvider>('gemini');
  const [inputMode, setInputMode] = useState<'single' | 'batch'>('single');
  const [keyLabel, setKeyLabel] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [batchInput, setBatchInput] = useState('');
  const [validateOnAdd, setValidateOnAdd] = useState(true);
  const [showKeyText, setShowKeyText] = useState(false);
  const [addingKey, setAddingKey] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [validatingId, setValidatingId] = useState<string | null>(null);
  const [validatingAll, setValidatingAll] = useState(false);

  // Route validator state
  const [testQuery, setTestQuery] = useState(SAMPLE_VALIDATION_QUERIES[0]);
  const [testingRoute, setTestingRoute] = useState(false);
  const [routePreview, setRoutePreview] = useState<RoutingPreviewResult | null>(null);

  // Daily free open-source catalog filter state
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'coding' | 'reasoning' | 'chat' | 'multimodal'>('all');

  const hr: HybridRoutingSettings = useMemo(() => {
    const existing = draft.hybridRouting;
    return {
      autoRouteByQuery: existing?.autoRouteByQuery ?? true,
      preferLatestGeminiPro: existing?.preferLatestGeminiPro ?? true,
      enableMultiKeyRotation: existing?.enableMultiKeyRotation ?? true,
      enableOpenRouterFallback: existing?.enableOpenRouterFallback ?? true,
      enableLocalWebGpuFallback: existing?.enableLocalWebGpuFallback ?? true,
      preferredOpenRouterModel: existing?.preferredOpenRouterModel ?? 'auto',
      reasoningProfile: existing?.reasoningProfile ?? 'adaptive',
    };
  }, [draft.hybridRouting]);

  useEffect(() => {
    let active = true;
    samayApi
      .getByokStatus()
      .then((res) => {
        if (active) setByok(res.byok);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingVault(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const patchHybrid = async (patch: Partial<HybridRoutingSettings>) => {
    await onPatchSettings({
      hybridRouting: {
        ...hr,
        ...patch,
      },
    });
  };

  const patchRoutingModel = async (
    slot: keyof SamaySettings['routingModels'],
    modelId: string
  ) => {
    await onPatchSettings({
      routingModels: {
        ...draft.routingModels,
        [slot]: modelId,
      },
    });
  };

  const parseBatchEntries = (raw: string): Array<{ label: string; apiKey: string }> => {
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));

    return lines
      .map((line, index) => {
        const sepMatch = line.match(/^([^:=]{1,42})\s*[:=]\s*(\S+)$/);
        if (sepMatch) {
          return {
            label: sepMatch[1].trim(),
            apiKey: sepMatch[2].trim(),
          };
        }
        return {
          label: provider === 'gemini' ? `My Gemini Key #${index + 1}` : `My OpenRouter Key #${index + 1}`,
          apiKey: line.trim(),
        };
      })
      .filter((entry) => entry.apiKey.length > 0);
  };

  const handleAddKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (inputMode === 'batch') {
      const entries = parseBatchEntries(batchInput);
      if (entries.length === 0) {
        setFormError('Paste at least one API key (one key per line).');
        return;
      }
      const invalidLine = entries.find((item) => item.apiKey.length < 16 || /\s/.test(item.apiKey));
      if (invalidLine) {
        setFormError(
          `Key "${invalidLine.label}" looks incomplete. Paste full API keys (16+ chars, no spaces).`
        );
        return;
      }

      setAddingKey(true);
      try {
        let latestByok: ByokConfigSummary | null = null;
        let addedCount = 0;
        let validCount = 0;
        let limitedCount = 0;
        const errors: string[] = [];

        for (const item of entries) {
          try {
            const res = await samayApi.addByokKey({
              provider,
              label: item.label,
              apiKey: item.apiKey,
              validateNow: validateOnAdd,
            });
            latestByok = res.byok;
            addedCount += 1;
            if (res.validation?.status === 'valid') validCount += 1;
            if (res.validation?.status === 'quota_limited') limitedCount += 1;
          } catch (err) {
            errors.push(
              `${item.label}: ${err instanceof Error ? err.message : 'could not save'}`
            );
          }
        }

        if (latestByok) setByok(latestByok);
        if (addedCount > 0) {
          setBatchInput('');
          notify({
            tone: errors.length > 0 ? 'warning' : 'success',
            title: `Saved ${addedCount} API Key${addedCount > 1 ? 's' : ''}`,
            description: validateOnAdd
              ? `${validCount} verified${limitedCount > 0 ? ` · ${limitedCount} in quota cooldown` : ''}${errors.length > 0 ? ` · ${errors.length} skipped` : ''}.`
              : 'Stored in active server memory with top priority.',
          });
        }
        if (errors.length > 0) {
          setFormError(errors.join(' | '));
        }
      } finally {
        setAddingKey(false);
      }
      return;
    }

    const trimmedKey = apiKeyInput.trim();
    if (trimmedKey.length < 16 || /\s/.test(trimmedKey)) {
      setFormError('Paste a complete API key (at least 16 characters, no spaces).');
      return;
    }

    setAddingKey(true);
    try {
      const res = await samayApi.addByokKey({
        provider,
        label: keyLabel.trim(),
        apiKey: trimmedKey,
        validateNow: validateOnAdd,
      });
      setByok(res.byok);
      setApiKeyInput('');
      setKeyLabel('');
      setShowKeyText(false);

      const v = res.validation;
      notify({
        tone:
          !validateOnAdd || v?.status === 'valid'
            ? 'success'
            : v?.status === 'quota_limited'
            ? 'warning'
            : 'error',
        title:
          v?.status === 'valid'
            ? `Key Verified · ${res.key.label}`
            : `${res.key.label} Saved`,
        description:
          v?.message || 'Saved in server memory and prioritized ahead of the default key.',
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to add API key.');
    } finally {
      setAddingKey(false);
    }
  };

  const handleValidateSingle = async (id: string) => {
    setValidatingId(id);
    try {
      const res = await samayApi.validateByokKey(id);
      setByok(res.byok);
      notify({
        tone:
          res.validation.status === 'valid'
            ? 'success'
            : res.validation.status === 'quota_limited'
            ? 'warning'
            : 'error',
        title: `${res.validation.label} · ${res.validation.status.replace('_', ' ')}`,
        description: res.validation.message,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Validation Failed',
        description: err instanceof Error ? err.message : 'Unable to validate key.',
      });
    } finally {
      setValidatingId(null);
    }
  };

  const handleValidateAll = async () => {
    setValidatingAll(true);
    try {
      const res = await samayApi.validateAllByokKeys();
      setByok(res.byok);
      const validCount = res.results.filter((r) => r.status === 'valid').length;
      const limitedCount = res.results.filter((r) => r.status === 'quota_limited').length;
      notify({
        tone: validCount > 0 ? 'success' : 'warning',
        title: `Validated ${res.results.length} Key(s)`,
        description: `${validCount} valid${limitedCount > 0 ? ` · ${limitedCount} in quota cooldown` : ''}.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Bulk Validation Error',
        description: err instanceof Error ? err.message : 'Could not validate keys.',
      });
    } finally {
      setValidatingAll(false);
    }
  };

  const handleToggleKey = async (key: ByokKeySummary) => {
    try {
      const res = await samayApi.updateByokKey(key.id, { enabled: !key.enabled });
      setByok(res.byok);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Update Failed',
        description: err instanceof Error ? err.message : 'Could not update key.',
      });
    }
  };

  const handleDeleteKey = async (key: ByokKeySummary) => {
    try {
      const res = await samayApi.deleteByokKey(key.id);
      setByok(res.byok);
      notify({
        tone: 'info',
        title: 'Key Removed',
        description: `${key.label} removed from active server memory.`,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Delete Failed',
        description: err instanceof Error ? err.message : 'Could not remove key.',
      });
    }
  };

  const handleValidateRoute = async (queryOverride?: string) => {
    const q = (queryOverride ?? testQuery).trim();
    if (!q) return;
    if (queryOverride !== undefined) setTestQuery(queryOverride);
    setTestingRoute(true);
    try {
      const res = await samayApi.previewQueryRouting(q, false);
      setRoutePreview(res.preview);
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Route Check Failed',
        description: err instanceof Error ? err.message : 'Unable to preview route.',
      });
    } finally {
      setTestingRoute(false);
    }
  };

  const handleSyncFreeModels = async () => {
    setSyncingCatalog(true);
    try {
      const res = await samayApi.checkDailyUpdates(true);
      onStateChange(res.state);
      notify({
        tone: 'success',
        title: 'Free Model Catalog Updated',
        description: res.updateState.notes,
      });
    } catch (err) {
      notify({
        tone: 'error',
        title: 'Catalog Sync Failed',
        description: err instanceof Error ? err.message : 'Unable to reach OpenRouter registry.',
      });
    } finally {
      setSyncingCatalog(false);
    }
  };

  const openSourceFreeModels = useMemo(() => {
    const raw = (state.updateState?.freeModels || []).filter(
      (m) => m.provider === 'OpenRouter Free' || m.provider === 'OpenCode Open-Source'
    );
    const term = catalogSearch.trim().toLowerCase();
    return raw.filter((m) => {
      if (catalogFilter !== 'all' && m.category && m.category !== catalogFilter) return false;
      if (!term) return true;
      return (
        m.name.toLowerCase().includes(term) ||
        m.id.toLowerCase().includes(term) ||
        m.capabilities.some((c) => c.toLowerCase().includes(term))
      );
    });
  }, [state.updateState?.freeModels, catalogSearch, catalogFilter]);

  const totalOpenSourceCount = useMemo(
    () =>
      (state.updateState?.freeModels || []).filter(
        (m) => m.provider === 'OpenRouter Free' || m.provider === 'OpenCode Open-Source'
      ).length,
    [state.updateState?.freeModels]
  );

  const lastSyncedLabel = state.updateState?.lastCheckedAt
    ? new Date(state.updateState.lastCheckedAt).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Pending initial sync';

  return (
    <div className="samay-glass rounded-2xl p-5 sm:p-6 space-y-8 border border-slate-200/75 dark:border-emerald-400/15">
      {/* SECTION 1: MULTI-KEY BYOK VAULT */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-emerald-50">
              BYOK Key Vault &amp; Multi-Key Pool
            </h2>
            <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5 max-w-xl">
              Add multiple Gemini API keys across your Gmail accounts plus an optional OpenRouter key. Keys rotate automatically on 429 limits and remain strictly in server memory.
            </p>
          </div>

          <button
            type="button"
            disabled={validatingAll || loadingVault}
            onClick={() => void handleValidateAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/25 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 disabled:opacity-50 cursor-pointer min-h-[38px]"
          >
            {validatingAll ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>{validatingAll ? 'Validating...' : 'Validate All Keys'}</span>
          </button>
        </div>

        {/* Summary Line (Quiet unboxed metadata) */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 dark:text-emerald-200/75 font-mono tabular-nums">
          <span>
            Gemini Pool: {byok ? `${byok.activeGeminiKeys}/${byok.geminiKeyCount} active` : 'Loading...'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            OpenRouter Free Fallback: {byok?.openRouterConfigured ? 'Connected' : 'Not configured'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Storage: Server RAM (masked display only)</span>
        </div>

        {/* Add Key Form */}
        <form onSubmit={handleAddKey} className="space-y-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-emerald-950/70 border border-slate-200/70 dark:border-emerald-400/15">
                {(['gemini', 'openrouter'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setProvider(p);
                      setFormError(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      provider === p
                        ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-900 dark:hover:text-emerald-50'
                    }`}
                  >
                    {p === 'gemini' ? 'Gemini API Key' : 'OpenRouter Key'}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-emerald-950/70 border border-slate-200/70 dark:border-emerald-400/15">
                {(['single', 'batch'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setInputMode(mode);
                      setFormError(null);
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      inputMode === mode
                        ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-900 dark:hover:text-emerald-50'
                    }`}
                  >
                    {mode === 'single' ? 'Single Key' : 'Multi-Key Paste'}
                  </button>
                ))}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-emerald-200/80 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={validateOnAdd}
                onChange={(e) => setValidateOnAdd(e.target.checked)}
                className="rounded border-slate-300 dark:border-emerald-400/30 text-[#0E3A5D] dark:text-emerald-500 focus:ring-0"
              />
              <span>Validate immediately</span>
            </label>
          </div>

          {inputMode === 'single' ? (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder={
                  provider === 'gemini' ? 'Label (e.g. Personal Gmail #1)' : 'Label (e.g. OpenRouter Free)'
                }
                maxLength={48}
                className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 min-h-[40px]"
              />

              <div className="sm:col-span-5 relative flex items-center">
                <input
                  type={showKeyText ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    provider === 'gemini' ? 'Paste AIza... Gemini API key' : 'Paste sk-or-... OpenRouter key'
                  }
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-emerald-50 min-h-[40px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKeyText((v) => !v)}
                  aria-label={showKeyText ? 'Hide key' : 'Show key'}
                  className="absolute right-2.5 text-slate-400 hover:text-slate-700 dark:text-emerald-300/60 dark:hover:text-emerald-100 cursor-pointer"
                >
                  {showKeyText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>

              <button
                type="submit"
                disabled={addingKey || !apiKeyInput.trim()}
                className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer min-h-[40px]"
              >
                {addingKey ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>
                  {addingKey
                    ? validateOnAdd
                      ? 'Validating...'
                      : 'Saving...'
                    : validateOnAdd
                    ? 'Save & Validate'
                    : 'Save API Key'}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <textarea
                rows={4}
                value={batchInput}
                onChange={(e) => setBatchInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  provider === 'gemini'
                    ? 'Paste 1 Gemini API key per line (optional "Label: Key"):\nGmail #1: AIzaSy...\nGmail #2: AIzaSy...\nAIzaSy...'
                    : 'Paste 1 OpenRouter API key per line:\nMain OpenRouter: sk-or-v1-...'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-emerald-50 resize-y"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-emerald-200/65">
                  Paste 2–3 Gmail keys at once — each line is added to automatic rotation.
                </span>
                <button
                  type="submit"
                  disabled={addingKey || !batchInput.trim()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer min-h-[40px]"
                >
                  {addingKey ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {addingKey
                      ? 'Importing...'
                      : validateOnAdd
                      ? 'Save & Validate All'
                      : 'Save All Keys'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-emerald-200/65">
            Your own API keys always take top priority over the default server key and remain strictly in server memory (never written to browser storage or disk).
          </p>

          {formError && (
            <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{formError}</span>
            </p>
          )}
        </form>

        {/* Active Keys List */}
        <div className="divide-y divide-slate-200/70 dark:divide-emerald-400/15 border-y border-slate-200/70 dark:border-emerald-400/15">
          {loadingVault ? (
            <div className="py-5 text-xs text-slate-500 dark:text-emerald-200/65 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Loading server key vault...</span>
            </div>
          ) : !byok || byok.keys.length === 0 ? (
            <div className="py-5 text-xs text-slate-500 dark:text-emerald-200/65">
              No API keys active yet. Add a Gemini or OpenRouter key above to enable cloud inference and rotation.
            </div>
          ) : (
            byok.keys.map((key) => {
              const st = getStatusPresentation(key);
              const isBusy = validatingId === key.id;
              return (
                <div
                  key={key.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400 dark:text-emerald-300/70 shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-emerald-50 truncate">
                        {key.label}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/65">
                        {key.maskedKey}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                      <span className="uppercase tracking-wide font-medium text-slate-600 dark:text-emerald-200/85">
                        {key.provider}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={`inline-flex items-center gap-1.5 font-medium ${st.textClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${st.dotClass}`} />
                        <span>{st.label}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{key.requestsServed} served</span>
                      {key.source === 'env' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Server Secret</span>
                        </>
                      )}
                    </div>
                    {key.lastError && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300/90 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{key.lastError}</span>
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleValidateSingle(key.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/20 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 disabled:opacity-50 cursor-pointer"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3 h-3" />
                      )}
                      <span>Validate</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleToggleKey(key)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/20 text-slate-600 dark:text-emerald-200/85 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
                    >
                      {key.enabled ? 'Pause' : 'Enable'}
                    </button>

                    {key.source === 'byok' && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteKey(key)}
                        aria-label={`Remove ${key.label}`}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-emerald-400/20 text-slate-500 hover:text-rose-600 dark:text-emerald-200/70 dark:hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* SECTION 2: QUERY-AWARE AUTO-ROUTER & HYBRID FALLBACK */}
      <section className="space-y-5 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-emerald-50">
            Query-Aware Auto-Router &amp; Hybrid Fallback
          </h2>
          <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
            Automatically matches each query to the optimal model and targeted reasoning depth, stepping cleanly across your keys and free fallbacks.
          </p>
        </div>

        {/* Reasoning Depth Profile */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-700 dark:text-emerald-100">
            Targeted Reasoning Depth
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {REASONING_PROFILES.map((rp) => {
              const active = hr.reasoningProfile === rp.id;
              return (
                <button
                  key={rp.id}
                  type="button"
                  onClick={() => void patchHybrid({ reasoningProfile: rp.id })}
                  className={`text-left rounded-xl px-3 py-2.5 border transition-colors cursor-pointer ${
                    active
                      ? 'border-[#0E3A5D] bg-[#0E3A5D]/6 dark:border-emerald-400 dark:bg-emerald-500/12'
                      : 'border-slate-200/80 dark:border-emerald-400/15 bg-white/60 dark:bg-[#051811]/60 hover:border-slate-300 dark:hover:border-emerald-400/35'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs font-semibold text-slate-900 dark:text-emerald-50">
                    <span>{rp.label}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-emerald-200/70 mt-0.5 leading-snug">
                    {rp.hint}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Hybrid Fallback Checkboxes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-emerald-100/90 cursor-pointer">
            <input
              type="checkbox"
              checked={hr.autoRouteByQuery}
              onChange={(e) => void patchHybrid({ autoRouteByQuery: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 dark:border-emerald-500/40"
            />
            <span>
              <strong className="font-semibold text-slate-900 dark:text-emerald-50">Auto-select model per query</strong>
              <span className="block text-[11px] text-slate-500 dark:text-emerald-200/65">
                Routes greetings to Flash Lite, coding to Neon, proofs/architecture to Carbon, research to Search-grounded Flash.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-emerald-100/90 cursor-pointer">
            <input
              type="checkbox"
              checked={hr.preferLatestGeminiPro}
              onChange={(e) => void patchHybrid({ preferLatestGeminiPro: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 dark:border-emerald-500/40"
            />
            <span>
              <strong className="font-semibold text-slate-900 dark:text-emerald-50">Enable Gemini 4 Pro &amp; Carbon</strong>
              <span className="block text-[11px] text-slate-500 dark:text-emerald-200/65">
                Targets gemini-4-neon &amp; gemini-4-carbon first; auto-steps down to Hydrogen / Lite on free-tier keys.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-emerald-100/90 cursor-pointer">
            <input
              type="checkbox"
              checked={hr.enableMultiKeyRotation}
              onChange={(e) => void patchHybrid({ enableMultiKeyRotation: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 dark:border-emerald-500/40"
            />
            <span>
              <strong className="font-semibold text-slate-900 dark:text-emerald-50">Multi-key auto-rotation</strong>
              <span className="block text-[11px] text-slate-500 dark:text-emerald-200/65">
                Cycles through healthy Gmail Gemini keys and places 429 keys in 65s cooldown.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-emerald-100/90 cursor-pointer">
            <input
              type="checkbox"
              checked={hr.enableOpenRouterFallback}
              onChange={(e) => void patchHybrid({ enableOpenRouterFallback: e.target.checked })}
              className="mt-0.5 rounded border-slate-300 dark:border-emerald-500/40"
            />
            <span>
              <strong className="font-semibold text-slate-900 dark:text-emerald-50">OpenRouter free open-source fallback</strong>
              <span className="block text-[11px] text-slate-500 dark:text-emerald-200/65">
                Automatically switches to live-synced :free open-source models if all Gemini keys exhaust quota.
              </span>
            </span>
          </label>
        </div>

        {/* Live Query Route Validator */}
        <div className="pt-4 border-t border-slate-200/60 dark:border-emerald-400/12 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 dark:text-emerald-50">
              Live Route &amp; Fallback Validator
            </span>
            <span className="text-[11px] text-slate-500 dark:text-emerald-200/65">
              Verify how SAMAY selects model, reasoning depth, and fallback order before sending.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleValidateRoute();
                }
              }}
              placeholder="Enter any English or Nepali query to test routing..."
              className="flex-1 rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 min-h-[40px]"
            />
            <button
              type="button"
              disabled={testingRoute || !testQuery.trim()}
              onClick={() => void handleValidateRoute()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-[#0E3A5D] text-[#0E3A5D] dark:border-emerald-400 dark:text-emerald-300 hover:bg-[#0E3A5D]/6 dark:hover:bg-emerald-500/10 disabled:opacity-50 cursor-pointer min-h-[40px]"
            >
              {testingRoute ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Route className="w-3.5 h-3.5" />
              )}
              <span>Validate Route</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-emerald-200/65">
            <span>Samples:</span>
            {SAMPLE_VALIDATION_QUERIES.map((sq) => (
              <button
                key={sq}
                type="button"
                onClick={() => void handleValidateRoute(sq)}
                className="underline decoration-slate-300 dark:decoration-emerald-400/35 hover:text-slate-900 dark:hover:text-emerald-100 cursor-pointer text-left"
              >
                {sq.length > 34 ? `${sq.slice(0, 34)}…` : sq}
              </button>
            ))}
          </div>

          {routePreview && (
            <div className="pt-3 border-t border-slate-200/60 dark:border-emerald-400/12 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[11px] text-slate-700 dark:text-emerald-100">
                <span className="font-semibold text-[#0E3A5D] dark:text-emerald-300">
                  {routePreview.decision.model}
                </span>
                <span aria-hidden="true">·</span>
                <span>Intent: {routePreview.decision.category.replace('_', ' ')}</span>
                <span aria-hidden="true">·</span>
                <span>Reasoning: {routePreview.decision.thinkingLevel}</span>
                <span aria-hidden="true">·</span>
                <span>Search: {routePreview.decision.usedSearch ? 'Enabled' : 'Off'}</span>
              </div>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80">
                {routePreview.decision.reason}
              </p>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/70 space-y-1">
                <div className="font-medium text-slate-700 dark:text-emerald-100/85">
                  Hybrid Fallback Order ({routePreview.activePoolSummary}):
                </div>
                <ol className="list-decimal list-inside space-y-0.5 font-mono">
                  {routePreview.fallbackChain.map((step, i) => (
                    <li key={`${step}-${i}`}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 3: LATEST GEMINI MODEL TARGETS */}
      <section className="space-y-4 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-emerald-50">
            Latest Gemini Models by Task
          </h2>
          <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
            Active Gemini 4 &amp; 3.1 series models. Live voice uses <span className="font-mono">gemini-4-live</span>, STT uses <span className="font-mono">gemini-3.5-transcribe</span>, and TTS uses <span className="font-mono">gemini-3.8-flash-lite-tts</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {(
            [
              { slot: 'fast', label: 'Quick Chat & Triage' },
              { slot: 'standard', label: 'Standard & General' },
              { slot: 'coding', label: 'Coding & Vibe Studio' },
              { slot: 'research', label: 'Research & Grounded Search' },
            ] as const
          ).map(({ slot, label }) => (
            <div key={slot} className="space-y-1.5">
              <label
                htmlFor={`route-model-${slot}`}
                className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75"
              >
                {label}
              </label>
              <select
                id={`route-model-${slot}`}
                value={draft.routingModels[slot]}
                onChange={(e) => void patchRoutingModel(slot, e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 min-h-[40px]"
              >
                {LATEST_GEMINI_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} ({opt.tier})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </section>

      {/* SECTION 4: DAILY UPDATED FREE OPEN-SOURCE MODELS (OPENROUTER & OPENCODE) */}
      <section className="space-y-4 pt-6 border-t border-slate-200/70 dark:border-emerald-400/15">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-950 dark:text-emerald-50">
              Daily Updated Free Open-Source Models (OpenRouter)
            </h2>
            <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
              Auto-refreshes every 24 hours · {totalOpenSourceCount} zero-cost models ready · Last synced {lastSyncedLabel}
            </p>
          </div>

          <button
            type="button"
            disabled={syncingCatalog}
            onClick={() => void handleSyncFreeModels()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/25 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 disabled:opacity-50 cursor-pointer min-h-[38px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`} />
            <span>{syncingCatalog ? 'Syncing...' : 'Sync Free Models Now'}</span>
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-emerald-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search Qwen, DeepSeek, Llama, Gemma, Mistral..."
              className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white dark:bg-[#051811] pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-emerald-50 min-h-[38px]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-emerald-950/70 border border-slate-200/70 dark:border-emerald-400/15 overflow-x-auto">
            {(['all', 'coding', 'reasoning', 'chat', 'multimodal'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatalogFilter(cat)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize whitespace-nowrap transition-colors cursor-pointer ${
                  catalogFilter === cat
                    ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-900 dark:hover:text-emerald-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Active Fallback Preference Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-emerald-200/75">
          <span>
            Fallback preference:{' '}
            <strong className="font-mono text-slate-900 dark:text-emerald-50">
              {hr.preferredOpenRouterModel === 'auto'
                ? 'Auto-select best free model per query'
                : hr.preferredOpenRouterModel}
            </strong>
          </span>
          {hr.preferredOpenRouterModel !== 'auto' && (
            <button
              type="button"
              onClick={() => void patchHybrid({ preferredOpenRouterModel: 'auto' })}
              className="text-xs font-medium text-[#0E3A5D] dark:text-emerald-300 hover:underline cursor-pointer"
            >
              Reset to Auto
            </button>
          )}
        </div>

        {/* Clean Scrollable Catalog List */}
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/65 dark:divide-emerald-400/12 border-y border-slate-200/70 dark:border-emerald-400/15">
          {openSourceFreeModels.length === 0 ? (
            <div className="py-6 text-xs text-slate-500 dark:text-emerald-200/65">
              No free open-source models match your filter. Try clearing the search or clicking Sync Free Models Now.
            </div>
          ) : (
            openSourceFreeModels.map((model) => {
              const isPinned = hr.preferredOpenRouterModel === model.id;
              return (
                <div
                  key={model.id}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50 truncate">
                      {model.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-emerald-200/65 font-mono">
                      <span className="truncate max-w-[260px]">{model.id}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatContextLength(model.contextLength)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">{model.capabilities.slice(0, 2).join(' · ')}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      void patchHybrid({
                        preferredOpenRouterModel: isPinned ? 'auto' : model.id,
                      })
                    }
                    className={`shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isPinned
                        ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 font-semibold'
                        : 'border border-slate-200 dark:border-emerald-400/20 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
                    }`}
                  >
                    {isPinned ? 'Preferred' : 'Use Fallback'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
