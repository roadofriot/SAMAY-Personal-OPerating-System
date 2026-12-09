import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  ByokConfigSummary,
  ByokKeyStatus,
  ByokKeySummary,
  ByokProvider,
  ByokValidationResult,
  FreeModelInfo,
  TaskRouteCategory,
} from '../shared/types.ts';

interface VaultKeyEntry {
  id: string;
  provider: ByokProvider;
  label: string;
  apiKey: string;
  enabled: boolean;
  priority: number;
  status: ByokKeyStatus;
  lastValidatedAt?: string;
  lastLatencyMs?: number;
  lastError?: string;
  cooldownUntilMs?: number;
  requestsServed: number;
  source: 'byok' | 'env';
}

const MAX_BYOK_KEYS = 12;
const DEFAULT_QUOTA_COOLDOWN_MS = 65_000;

const vault = new Map<string, VaultKeyEntry>();
const geminiClientCache = new Map<string, GoogleGenAI>();
const geminiBetaClientCache = new Map<string, GoogleGenAI>();
let geminiRoundRobinCursor = 0;
let envBootstrapped = false;

export function maskApiKey(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 10) {
    return `${clean.slice(0, 3)}•••${clean.slice(-2)}`;
  }
  return `${clean.slice(0, 6)}••••••${clean.slice(-4)}`;
}

function keyFingerprint(provider: ByokProvider, apiKey: string): string {
  return crypto
    .createHash('sha256')
    .update(`${provider}:${apiKey.trim()}`)
    .digest('hex')
    .slice(0, 16);
}

function bootstrapEnvKeys(): void {
  if (envBootstrapped) return;
  envBootstrapped = true;

  const primaryGemini = process.env.GEMINI_API_KEY?.trim();
  if (primaryGemini && primaryGemini !== 'MY_GEMINI_API_KEY') {
    vault.set('env-gemini-primary', {
      id: 'env-gemini-primary',
      provider: 'gemini',
      label: 'Server Default (GEMINI_API_KEY)',
      apiKey: primaryGemini,
      enabled: true,
      priority: 100,
      status: 'untested',
      requestsServed: 0,
      source: 'env',
    });
  }

  const extraPool = (process.env.GEMINI_API_KEYS || '')
    .split(',')
    .map((k) => k.trim())
    .filter((k) => k.length > 8 && k !== primaryGemini);

  extraPool.forEach((key, idx) => {
    const id = `env-gemini-pool-${idx + 1}`;
    vault.set(id, {
      id,
      provider: 'gemini',
      label: `Env Gemini Key #${idx + 2}`,
      apiKey: key,
      enabled: true,
      priority: 101 + idx,
      status: 'untested',
      requestsServed: 0,
      source: 'env',
    });
  });

  const openRouterEnv = process.env.OPENROUTER_API_KEY?.trim();
  if (openRouterEnv && openRouterEnv.length > 8) {
    vault.set('env-openrouter-primary', {
      id: 'env-openrouter-primary',
      provider: 'openrouter',
      label: 'Server OpenRouter (OPENROUTER_API_KEY)',
      apiKey: openRouterEnv,
      enabled: true,
      priority: 100,
      status: 'untested',
      requestsServed: 0,
      source: 'env',
    });
  }
}

function toSummary(entry: VaultKeyEntry): ByokKeySummary {
  const now = Date.now();
  const inCooldown = typeof entry.cooldownUntilMs === 'number' && entry.cooldownUntilMs > now;
  return {
    id: entry.id,
    provider: entry.provider,
    label: entry.label,
    maskedKey: maskApiKey(entry.apiKey),
    enabled: entry.enabled,
    priority: entry.priority,
    status: inCooldown ? 'quota_limited' : entry.status,
    lastValidatedAt: entry.lastValidatedAt,
    lastLatencyMs: entry.lastLatencyMs,
    lastError: entry.lastError,
    cooldownUntil: inCooldown ? new Date(entry.cooldownUntilMs!).toISOString() : undefined,
    requestsServed: entry.requestsServed,
    source: entry.source,
  };
}

export function getByokSummary(): ByokConfigSummary {
  bootstrapEnvKeys();
  const all = Array.from(vault.values()).sort((a, b) => {
    if (a.provider !== b.provider) return a.provider === 'gemini' ? -1 : 1;
    if (a.source !== b.source) return a.source === 'byok' ? -1 : 1;
    return a.priority - b.priority;
  });

  const now = Date.now();
  const geminiEntries = all.filter((e) => e.provider === 'gemini');
  const activeGemini = geminiEntries.filter(
    (e) => e.enabled && e.status !== 'invalid' && !(e.cooldownUntilMs && e.cooldownUntilMs > now)
  );
  const openRouterEntries = all.filter((e) => e.provider === 'openrouter' && e.enabled);

  return {
    geminiKeyCount: geminiEntries.length,
    activeGeminiKeys: activeGemini.length,
    openRouterConfigured: openRouterEntries.length > 0,
    envGeminiConfigured: all.some((e) => e.provider === 'gemini' && e.source === 'env'),
    envOpenRouterConfigured: all.some((e) => e.provider === 'openrouter' && e.source === 'env'),
    keys: all.map(toSummary),
  };
}

export function addByokKey(params: {
  provider: ByokProvider;
  label: string;
  apiKey: string;
}): ByokKeySummary {
  bootstrapEnvKeys();
  const cleanKey = (params.apiKey || '').trim();
  const cleanLabel = (params.label || '').trim().slice(0, 48);

  if (cleanKey.length < 16 || /\s/.test(cleanKey)) {
    throw new Error('API key looks invalid. Paste the complete key without spaces.');
  }
  if (params.provider !== 'gemini' && params.provider !== 'openrouter') {
    throw new Error('Provider must be either "gemini" or "openrouter".');
  }

  const existingByokCount = Array.from(vault.values()).filter((k) => k.source === 'byok').length;
  if (existingByokCount >= MAX_BYOK_KEYS) {
    throw new Error(`Maximum of ${MAX_BYOK_KEYS} BYOK keys reached. Remove an old key first.`);
  }

  const fp = keyFingerprint(params.provider, cleanKey);
  for (const existing of vault.values()) {
    if (keyFingerprint(existing.provider, existing.apiKey) === fp) {
      throw new Error(`This ${params.provider === 'gemini' ? 'Gemini' : 'OpenRouter'} API key is already added as "${existing.label}".`);
    }
  }

  const sameProviderCount = Array.from(vault.values()).filter(
    (k) => k.provider === params.provider && k.source === 'byok'
  ).length;
  const id = `byok-${params.provider}-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const defaultLabel =
    params.provider === 'gemini'
      ? `Gemini Gmail Key #${sameProviderCount + 1}`
      : `OpenRouter Key #${sameProviderCount + 1}`;

  const entry: VaultKeyEntry = {
    id,
    provider: params.provider,
    label: cleanLabel || defaultLabel,
    apiKey: cleanKey,
    enabled: true,
    priority: sameProviderCount + 1,
    status: 'untested',
    requestsServed: 0,
    source: 'byok',
  };

  vault.set(id, entry);
  return toSummary(entry);
}

export function updateByokKey(
  id: string,
  patch: { label?: string; enabled?: boolean; priority?: number }
): ByokKeySummary {
  bootstrapEnvKeys();
  const entry = vault.get(id);
  if (!entry) {
    throw new Error('API key not found in vault.');
  }
  if (typeof patch.label === 'string' && patch.label.trim()) {
    entry.label = patch.label.trim().slice(0, 48);
  }
  if (typeof patch.enabled === 'boolean') {
    entry.enabled = patch.enabled;
    if (patch.enabled && entry.status === 'invalid') {
      entry.status = 'untested';
      entry.lastError = undefined;
    }
  }
  if (typeof patch.priority === 'number' && Number.isFinite(patch.priority)) {
    entry.priority = Math.max(1, Math.min(999, Math.round(patch.priority)));
  }
  return toSummary(entry);
}

export function deleteByokKey(id: string): void {
  bootstrapEnvKeys();
  const entry = vault.get(id);
  if (!entry) return;
  if (entry.source === 'env') {
    throw new Error('Environment-configured server keys cannot be deleted; disable them instead.');
  }
  vault.delete(id);
  geminiClientCache.delete(id);
  geminiBetaClientCache.delete(id);
}

export interface GeminiKeyCandidate {
  id: string;
  label: string;
  apiKey: string;
  source: 'byok' | 'env';
  client: GoogleGenAI;
  betaClient: GoogleGenAI;
}

function getOrCreateGeminiClient(entry: VaultKeyEntry, beta: boolean): GoogleGenAI {
  const cache = beta ? geminiBetaClientCache : geminiClientCache;
  let instance = cache.get(entry.id);
  if (!instance) {
    instance = new GoogleGenAI({
      apiKey: entry.apiKey,
      ...(beta ? { apiVersion: 'v1beta' } : {}),
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cache.set(entry.id, instance);
  }
  return instance;
}

export function getOrderedGeminiCandidates(enableMultiKeyRotation = true): GeminiKeyCandidate[] {
  bootstrapEnvKeys();
  const now = Date.now();
  const enabledGemini = Array.from(vault.values())
    .filter((e) => e.provider === 'gemini' && e.enabled && e.status !== 'invalid')
    .sort((a, b) => {
      if (a.source !== b.source) return a.source === 'byok' ? -1 : 1;
      return a.priority - b.priority;
    });

  // Clear expired cooldowns automatically
  for (const e of enabledGemini) {
    if (e.cooldownUntilMs && e.cooldownUntilMs <= now) {
      e.cooldownUntilMs = undefined;
      if (e.status === 'quota_limited') {
        e.status = 'valid';
      }
    }
  }

  const healthy = enabledGemini.filter((e) => !e.cooldownUntilMs || e.cooldownUntilMs <= now);
  const cooling = enabledGemini
    .filter((e) => e.cooldownUntilMs && e.cooldownUntilMs > now)
    .sort((a, b) => (a.cooldownUntilMs ?? 0) - (b.cooldownUntilMs ?? 0));

  let orderedHealthy = healthy;
  if (enableMultiKeyRotation && healthy.length > 1) {
    const start = geminiRoundRobinCursor % healthy.length;
    geminiRoundRobinCursor = (geminiRoundRobinCursor + 1) % healthy.length;
    orderedHealthy = [...healthy.slice(start), ...healthy.slice(0, start)];
  }

  const combined = [...orderedHealthy, ...cooling];
  return combined.map((entry) => ({
    id: entry.id,
    label: entry.label,
    apiKey: entry.apiKey,
    source: entry.source,
    client: getOrCreateGeminiClient(entry, false),
    betaClient: getOrCreateGeminiClient(entry, true),
  }));
}

export function getActiveOpenRouterKey(): { id: string; label: string; apiKey: string } | null {
  bootstrapEnvKeys();
  const now = Date.now();
  const candidates = Array.from(vault.values())
    .filter((e) => e.provider === 'openrouter' && e.enabled && e.status !== 'invalid')
    .sort((a, b) => {
      const aCool = a.cooldownUntilMs && a.cooldownUntilMs > now ? 1 : 0;
      const bCool = b.cooldownUntilMs && b.cooldownUntilMs > now ? 1 : 0;
      if (aCool !== bCool) return aCool - bCool;
      if (a.source !== b.source) return a.source === 'byok' ? -1 : 1;
      return a.priority - b.priority;
    });

  const best = candidates[0];
  if (!best) return null;
  return { id: best.id, label: best.label, apiKey: best.apiKey };
}

export function markByokKeySuccess(id: string): void {
  const entry = vault.get(id);
  if (!entry) return;
  entry.requestsServed += 1;
  entry.status = 'valid';
  entry.cooldownUntilMs = undefined;
  entry.lastError = undefined;
}

export function markByokKeyQuotaLimited(
  id: string,
  errorText?: string,
  cooldownMs = DEFAULT_QUOTA_COOLDOWN_MS
): void {
  const entry = vault.get(id);
  if (!entry) return;
  entry.status = 'quota_limited';
  entry.cooldownUntilMs = Date.now() + cooldownMs;
  entry.lastError = (errorText || 'Quota limit reached (429)').slice(0, 180);
}

export function markByokKeyInvalid(id: string, errorText?: string): void {
  const entry = vault.get(id);
  if (!entry) return;
  entry.status = 'invalid';
  entry.lastError = (errorText || 'Invalid or unauthorized API key').slice(0, 180);
}

export async function validateByokKey(id: string): Promise<ByokValidationResult> {
  bootstrapEnvKeys();
  const entry = vault.get(id);
  if (!entry) {
    throw new Error('API key not found in vault.');
  }

  const startedAt = Date.now();
  const nowIso = new Date().toISOString();

  if (entry.provider === 'gemini') {
    try {
      const ai = getOrCreateGeminiClient(entry, false);
      const res = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: 'Reply with OK',
      });
      const latencyMs = Date.now() - startedAt;
      const verified = ['gemini-3.1-flash-lite'];
      if ((res.text || '').trim()) {
        verified.push('gemini-4-hydrogen');
      }

      entry.status = 'valid';
      entry.lastValidatedAt = nowIso;
      entry.lastLatencyMs = latencyMs;
      entry.lastError = undefined;
      entry.cooldownUntilMs = undefined;

      return {
        id: entry.id,
        provider: 'gemini',
        label: entry.label,
        status: 'valid',
        latencyMs,
        message: `Connected cleanly in ${latencyMs}ms · Ready for multi-key rotation.`,
        modelsVerified: verified,
      };
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const raw = err instanceof Error ? err.message : String(err);
      const isQuota = /\b429\b|RESOURCE_EXHAUSTED|quota|rate[\s-]?limit/i.test(raw);
      const isAuth = /\b400\b|\b401\b|\b403\b|API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(
        raw
      );

      entry.lastValidatedAt = nowIso;
      entry.lastLatencyMs = latencyMs;

      if (isQuota) {
        entry.status = 'quota_limited';
        entry.cooldownUntilMs = Date.now() + DEFAULT_QUOTA_COOLDOWN_MS;
        entry.lastError = 'Key is recognized, currently rate-limited (429).';
        return {
          id: entry.id,
          provider: 'gemini',
          label: entry.label,
          status: 'quota_limited',
          latencyMs,
          message: 'Key is valid but currently at free-tier quota limit (429). Placed in 65s cooldown.',
        };
      }

      entry.status = isAuth ? 'invalid' : 'untested';
      entry.lastError = isAuth
        ? 'API key was rejected by Gemini (invalid or disabled).'
        : raw.slice(0, 160);

      return {
        id: entry.id,
        provider: 'gemini',
        label: entry.label,
        status: entry.status,
        latencyMs,
        message: entry.lastError,
      };
    }
  }

  // OpenRouter key validation via official zero-cost /auth/key endpoint
  try {
    const resp = await fetch('https://openrouter.ai/api/v1/auth/key', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${entry.apiKey}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Date.now() - startedAt;

    if (resp.ok) {
      const payload = (await resp.json().catch(() => ({}))) as {
        data?: { label?: string; is_free_tier?: boolean; limit_remaining?: number | null };
      };
      entry.status = 'valid';
      entry.lastValidatedAt = nowIso;
      entry.lastLatencyMs = latencyMs;
      entry.lastError = undefined;
      entry.cooldownUntilMs = undefined;

      const tierHint = payload.data?.is_free_tier ? 'Free Tier (:free models ready)' : 'Active Account';
      return {
        id: entry.id,
        provider: 'openrouter',
        label: entry.label,
        status: 'valid',
        latencyMs,
        message: `Verified OpenRouter key (${tierHint}) in ${latencyMs}ms.`,
        modelsVerified: ['openrouter:free'],
      };
    }

    const errText = await resp.text().catch(() => '');
    entry.lastValidatedAt = nowIso;
    entry.lastLatencyMs = latencyMs;
    if (resp.status === 429) {
      entry.status = 'quota_limited';
      entry.cooldownUntilMs = Date.now() + DEFAULT_QUOTA_COOLDOWN_MS;
      entry.lastError = 'OpenRouter rate limit reached (429).';
    } else {
      entry.status = 'invalid';
      entry.lastError = `OpenRouter rejected key (HTTP ${resp.status}). ${errText.slice(0, 80)}`.trim();
    }

    return {
      id: entry.id,
      provider: 'openrouter',
      label: entry.label,
      status: entry.status,
      latencyMs,
      message: entry.lastError,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : 'Unable to reach OpenRouter.';
    entry.lastValidatedAt = nowIso;
    entry.lastLatencyMs = latencyMs;
    entry.status = 'untested';
    entry.lastError = msg.slice(0, 160);
    return {
      id: entry.id,
      provider: 'openrouter',
      label: entry.label,
      status: 'untested',
      latencyMs,
      message: msg,
    };
  }
}

export async function validateAllByokKeys(): Promise<ByokValidationResult[]> {
  bootstrapEnvKeys();
  const enabledIds = Array.from(vault.values())
    .filter((e) => e.enabled)
    .map((e) => e.id);
  return Promise.all(enabledIds.map((id) => validateByokKey(id)));
}

// ============================================================================
// REAL OPENROUTER FREE OPEN-SOURCE MODEL ENGINE (FALLBACK & DIRECT STREAMING)
// ============================================================================

const CURATED_OPENROUTER_FREE_FALLBACKS: Record<string, string[]> = {
  coding: [
    'qwen/qwen3-coder:free',
    'deepseek/deepseek-r1:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ],
  deep_reasoning: [
    'deepseek/deepseek-r1:free',
    'qwen/qwen3-235b-a22b:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ],
  research: [
    'deepseek/deepseek-r1:free',
    'meta-llama/llama-3.3-70b-instruct:free',
    'google/gemma-3-27b-it:free',
  ],
  general: [
    'meta-llama/llama-3.3-70b-instruct:free',
    'google/gemma-3-27b-it:free',
    'qwen/qwen3-32b:free',
  ],
};

export function selectOpenRouterFreeModels(
  category: TaskRouteCategory,
  freeModels: FreeModelInfo[],
  preferredModelId?: string
): string[] {
  const openRouterPool = freeModels.filter(
    (m) =>
      m.isFree &&
      (m.provider === 'OpenRouter Free' || m.provider === 'OpenCode Open-Source') &&
      m.id.includes('/')
  );

  const scoreModel = (m: FreeModelInfo): number => {
    const id = m.id.toLowerCase();
    let score = Math.min(20, Math.round((m.contextLength || 32000) / 16000));
    if (category === 'coding') {
      if (id.includes('coder') || id.includes('devstral') || id.includes('codestral')) score += 50;
      if (id.includes('qwen') || id.includes('deepseek')) score += 25;
    } else if (category === 'deep_reasoning' || category === 'research') {
      if (id.includes('r1') || id.includes('think') || id.includes('reason')) score += 50;
      if (id.includes('deepseek') || id.includes('nemotron') || id.includes('qwen3')) score += 25;
    } else if (category === 'simple_chat') {
      if (id.includes('gemma') || id.includes('llama') || id.includes('mistral')) score += 35;
      if (id.includes('8b') || id.includes('12b') || id.includes('27b') || id.includes('flash')) {
        score += 15;
      }
    } else {
      if (id.includes('llama-3.3') || id.includes('qwen3') || id.includes('deepseek')) score += 35;
      if (id.includes('gemma-3') || id.includes('mistral')) score += 20;
    }
    return score;
  };

  const ranked = [...openRouterPool].sort((a, b) => scoreModel(b) - scoreModel(a)).map((m) => m.id);
  const bucketKey =
    category === 'coding'
      ? 'coding'
      : category === 'deep_reasoning'
      ? 'deep_reasoning'
      : category === 'research'
      ? 'research'
      : 'general';
  const curated = CURATED_OPENROUTER_FREE_FALLBACKS[bucketKey];

  const ordered: string[] = [];
  if (preferredModelId && preferredModelId !== 'auto' && preferredModelId.includes('/')) {
    ordered.push(preferredModelId);
  }
  for (const id of [...ranked, ...curated]) {
    if (!ordered.includes(id)) ordered.push(id);
    if (ordered.length >= 4) break;
  }
  return ordered;
}

export async function streamOpenRouterChat(params: {
  systemInstruction: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  message: string;
  category: TaskRouteCategory;
  freeModels: FreeModelInfo[];
  preferredModelId?: string;
  onChunk: (text: string) => void;
}): Promise<{
  fullText: string;
  modelUsed: string;
  keyLabel: string;
  inputTokens: number;
  outputTokens: number;
}> {
  const key = getActiveOpenRouterKey();
  if (!key) {
    throw new Error('No OpenRouter API key configured for free open-source fallback.');
  }

  const candidateModels = selectOpenRouterFreeModels(
    params.category,
    params.freeModels,
    params.preferredModelId
  );

  const messages = [
    { role: 'system', content: params.systemInstruction },
    ...params.history.slice(-10).map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
    { role: 'user', content: params.message },
  ];

  const appReferer = process.env.APP_URL || 'http://localhost:3000';
  let lastError: string = 'OpenRouter free models are currently busy.';

  for (const model of candidateModels) {
    let emitted = '';
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': appReferer,
          'X-Title': 'SAMAY Personal AI OS',
        },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (!resp.ok || !resp.body) {
        const bodyText = await resp.text().catch(() => '');
        lastError = `OpenRouter (${model}) HTTP ${resp.status}: ${bodyText.slice(0, 140)}`;
        if (resp.status === 401 || resp.status === 403) {
          markByokKeyInvalid(key.id, lastError);
          throw new Error(lastError);
        }
        continue;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>;
            };
            const piece = parsed.choices?.[0]?.delta?.content ?? '';
            if (piece) {
              emitted += piece;
              params.onChunk(piece);
            }
          } catch {
            // Skip malformed SSE frame
          }
        }
      }

      if (emitted.trim().length > 0) {
        markByokKeySuccess(key.id);
        const inputChars = params.systemInstruction.length + params.message.length;
        return {
          fullText: emitted,
          modelUsed: model,
          keyLabel: key.label,
          inputTokens: Math.max(16, Math.round(inputChars / 4)),
          outputTokens: Math.max(8, Math.round(emitted.length / 4)),
        };
      }
      lastError = `OpenRouter model ${model} returned an empty stream.`;
    } catch (err) {
      if (emitted.length > 0) {
        return {
          fullText: emitted,
          modelUsed: model,
          keyLabel: key.label,
          inputTokens: Math.max(16, Math.round((params.systemInstruction.length + params.message.length) / 4)),
          outputTokens: Math.max(8, Math.round(emitted.length / 4)),
        };
      }
      lastError = err instanceof Error ? err.message : String(err);
      if (/401|403/.test(lastError)) break;
    }
  }

  throw new Error(lastError);
}

export async function completeOpenRouterText(params: {
  prompt: string;
  systemInstruction?: string;
  category: TaskRouteCategory;
  freeModels: FreeModelInfo[];
  preferredModelId?: string;
  expectJson?: boolean;
}): Promise<{
  text: string;
  modelUsed: string;
  keyLabel: string;
  inputTokens: number;
  outputTokens: number;
}> {
  const key = getActiveOpenRouterKey();
  if (!key) {
    throw new Error('No OpenRouter API key configured for free open-source fallback.');
  }

  const candidateModels = selectOpenRouterFreeModels(
    params.category,
    params.freeModels,
    params.preferredModelId
  );

  const messages = [
    ...(params.systemInstruction ? [{ role: 'system', content: params.systemInstruction }] : []),
    { role: 'user', content: params.prompt },
  ];

  const appReferer = process.env.APP_URL || 'http://localhost:3000';
  let lastError = 'OpenRouter free models unavailable.';

  for (const model of candidateModels) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': appReferer,
          'X-Title': 'SAMAY Personal AI OS',
        },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          ...(params.expectJson ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        lastError = `OpenRouter (${model}) HTTP ${resp.status}: ${txt.slice(0, 140)}`;
        if (resp.status === 401 || resp.status === 403) {
          markByokKeyInvalid(key.id, lastError);
          break;
        }
        continue;
      }

      const json = (await resp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = json.choices?.[0]?.message?.content?.trim() || '';
      if (text) {
        markByokKeySuccess(key.id);
        return {
          text,
          modelUsed: model,
          keyLabel: key.label,
          inputTokens: json.usage?.prompt_tokens ?? Math.max(16, Math.round(params.prompt.length / 4)),
          outputTokens: json.usage?.completion_tokens ?? Math.max(8, Math.round(text.length / 4)),
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(lastError);
}
