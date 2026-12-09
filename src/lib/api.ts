import type {
  AiOperationMode,
  AttachmentPayload,
  ByokConfigSummary,
  ByokKeySummary,
  ByokProvider,
  ByokValidationResult,
  ChatMessage,
  HarnessRun,
  MemoryItem,
  MessagePollSource,
  MoodMode,
  PersonalityStyle,
  PrivacyConsentSettings,
  ReminderItem,
  ResearchReport,
  RoutingPreviewResult,
  SamaySettings,
  SamayState,
  SandboxMessage,
  ScheduledNotification,
  SharedArtifact,
  SkillItem,
  ToneAdaptationSnapshot,
  TonePersonalityConfig,
  UpdateCheckState,
  UserProfile,
  VibeCodeRun,
  VibeLanguageStack,
  VibeToolingMode,
  VoiceName,
  WebsiteConfig,
  WebsiteContentItem,
  WorkspaceNode,
} from '../../shared/types';
import {
  cacheSamayState,
  enqueueOfflineAction,
  getCachedSamayState,
} from './offlineSync';
import {
  isLocalLlmLoaded,
  LOCAL_WEBGPU_MODELS,
  runLocalWebGpuChat,
  runLocalWebGpuCodeAnalysis,
} from './localLlm';

let currentAiMode: AiOperationMode = 'cloud-first';
let currentLocalModelId: string = LOCAL_WEBGPU_MODELS[0].id;

function syncRuntimeConfigFromState(state?: SamayState | null) {
  if (!state?.settings) return;
  if (state.settings.aiOperationMode) {
    currentAiMode = state.settings.aiOperationMode;
  }
  if (state.settings.localModelId) {
    currentLocalModelId = state.settings.localModelId;
  }
}

function recordLocalUsageInDraft(
  draft: SamayState,
  params: {
    model: string;
    category: 'chat' | 'coding';
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
  }
) {
  const m = draft.usageMetrics;
  if (!m) return;
  const total = params.inputTokens + params.outputTokens;
  const now = new Date().toISOString();
  m.totalRequests += 1;
  m.localRequests += 1;
  m.totalInputTokens += params.inputTokens;
  m.totalOutputTokens += params.outputTokens;
  m.totalTokens += total;

  const existing = m.byModel[params.model];
  if (existing) {
    const nextReq = existing.requests + 1;
    existing.avgLatencyMs = Math.round(
      (existing.avgLatencyMs * existing.requests + params.latencyMs) / nextReq
    );
    existing.requests = nextReq;
    existing.inputTokens += params.inputTokens;
    existing.outputTokens += params.outputTokens;
    existing.totalTokens += total;
    existing.lastUsedAt = now;
  } else {
    m.byModel[params.model] = {
      model: params.model,
      runtime: 'local',
      requests: 1,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      totalTokens: total,
      avgLatencyMs: params.latencyMs,
      lastUsedAt: now,
    };
  }

  const cat = m.byCategory[params.category];
  if (cat) {
    cat.requests += 1;
    cat.totalTokens += total;
  } else {
    m.byCategory[params.category] = { requests: 1, totalTokens: total };
  }

  m.recentEvents.unshift({
    id: `use-local-${Date.now()}`,
    model: params.model,
    runtime: 'local',
    category: params.category,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    totalTokens: total,
    latencyMs: params.latencyMs,
    timestamp: now,
  });
  m.recentEvents = m.recentEvents.slice(0, 40);
}

function reportLocalUsageBestEffort(payload: {
  model: string;
  category: 'chat' | 'coding';
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}) {
  if (currentAiMode === 'offline-only') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  void fetch('/api/usage/local', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  return err instanceof TypeError;
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  if (data && typeof data === 'object' && 'state' in data && data.state) {
    void cacheSamayState(data.state as SamayState);
  }
  return data as T;
}

async function offlineCapableMutation<T extends { state: SamayState }>(params: {
  label: string;
  url: string;
  method: 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  applyOptimistic: (draft: SamayState) => Partial<T>;
}): Promise<T> {
  try {
    return await jsonRequest<T>(params.url, {
      method: params.method,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
    });
  } catch (err) {
    if (!isNetworkFailure(err)) throw err;
    const cached = await getCachedSamayState();
    if (!cached) throw err;

    const draft: SamayState = structuredClone(cached);
    const extra = params.applyOptimistic(draft);
    await cacheSamayState(draft);
    await enqueueOfflineAction({
      label: params.label,
      url: params.url,
      method: params.method,
      body: params.body,
    });
    return { ...extra, state: draft } as T;
  }
}

export const samayApi = {
  setAiRuntimeConfig(mode: AiOperationMode, localModelId?: string) {
    currentAiMode = mode;
    if (localModelId) currentLocalModelId = localModelId;
  },

  getAiRuntimeConfig(): { mode: AiOperationMode; localModelId: string } {
    return { mode: currentAiMode, localModelId: currentLocalModelId };
  },

  async getState(): Promise<SamayState> {
    try {
      const fresh = await jsonRequest<SamayState>('/api/state');
      syncRuntimeConfigFromState(fresh);
      void cacheSamayState(fresh);
      return fresh;
    } catch (err) {
      const cached = await getCachedSamayState();
      if (cached) {
        syncRuntimeConfigFromState(cached);
        return cached;
      }
      throw err;
    }
  },

  createConversation: (title?: string) =>
    offlineCapableMutation<{ conversation: SamayState['conversations'][0]; state: SamayState }>({
      label: `Create conversation "${title || 'New Conversation'}"`,
      url: '/api/conversations',
      method: 'POST',
      body: { title },
      applyOptimistic: (draft) => {
        const conversation = {
          id: `conv-local-${Date.now()}`,
          title: title?.trim() || 'New Conversation',
          projectId: draft.activeProjectId,
          updatedAt: new Date().toISOString(),
          messages: [],
        };
        draft.conversations.unshift(conversation);
        return { conversation };
      },
    }),

  deleteConversation: (id: string) =>
    offlineCapableMutation<{ state: SamayState }>({
      label: 'Delete conversation',
      url: `/api/conversations/${encodeURIComponent(id)}`,
      method: 'DELETE',
      applyOptimistic: (draft) => {
        draft.conversations = draft.conversations.filter((c) => c.id !== id);
        return {};
      },
    }),

  async streamChat(params: {
    conversationId: string;
    message: string;
    mood: MoodMode;
    attachments?: AttachmentPayload[];
    forceSearch?: boolean;
    onChunk: (text: string) => void;
    onTone?: (snapshot: ToneAdaptationSnapshot) => void;
  }): Promise<{
    conversationId: string;
    assistantMessage: ChatMessage;
    retrievedMemories: string[];
    toneSnapshot?: ToneAdaptationSnapshot | null;
    state: SamayState;
  }> {
    const isOfflineBrowser = typeof navigator !== 'undefined' && !navigator.onLine;
    const hasAttachments = Boolean(params.attachments && params.attachments.length > 0);
    const shouldUseLocalHybrid =
      currentAiMode === 'hybrid' &&
      !params.forceSearch &&
      !hasAttachments &&
      (isLocalLlmLoaded(currentLocalModelId) || isOfflineBrowser);
    const forceLocal = currentAiMode === 'offline-only' || isOfflineBrowser || shouldUseLocalHybrid;

    const executeLocalChat = async (fallbackReason?: string) => {
      const cached = await getCachedSamayState();
      if (!cached) {
        throw new Error('No local workspace snapshot cached yet. Connect once to initialize SAMAY.');
      }
      const draft: SamayState = structuredClone(cached);
      let conv = draft.conversations.find((c) => c.id === params.conversationId);
      const now = new Date().toISOString();
      if (!conv) {
        conv = {
          id: params.conversationId || `conv-local-${Date.now()}`,
          title: params.message.trim().slice(0, 48) || 'Local Chat',
          projectId: draft.activeProjectId,
          updatedAt: now,
          messages: [],
        };
        draft.conversations.unshift(conv);
      }

      const historyBefore = [...conv.messages];
      const localRes = await runLocalWebGpuChat({
        state: draft,
        history: historyBefore,
        message: params.message.trim(),
        mood: params.mood,
        modelId: currentLocalModelId,
        onChunk: params.onChunk,
      });

      const userMsg: ChatMessage = {
        id: `msg-u-local-${Date.now()}`,
        role: 'user',
        content: params.message.trim(),
        createdAt: now,
        moodUsed: params.mood,
      };

      const assistantMsg: ChatMessage = {
        id: `msg-a-local-${Date.now() + 1}`,
        role: 'assistant',
        content: localRes.fullText,
        createdAt: new Date().toISOString(),
        moodUsed: params.mood,
        routing: {
          category: 'simple_chat',
          model: `${localRes.modelId} (${localRes.device.toUpperCase()})`,
          thinkingLevel: 'LOW',
          usedSearch: false,
          reason:
            fallbackReason ||
            (currentAiMode === 'offline-only'
              ? 'Offline-Only mode — executed 100% locally via WebGPU Transformers.js'
              : currentAiMode === 'hybrid'
              ? 'Hybrid mode — routed directly to on-device WebGPU LLM'
              : 'Network offline — automatic local WebGPU fallback'),
          estimatedTokens: localRes.inputTokens + localRes.outputTokens,
          latencyMs: localRes.latencyMs,
        },
      };

      if (conv.messages.length === 0 || conv.title === 'New Conversation') {
        conv.title = params.message.trim().slice(0, 52);
      }
      conv.messages.push(userMsg, assistantMsg);
      conv.updatedAt = assistantMsg.createdAt;

      recordLocalUsageInDraft(draft, {
        model: `${localRes.modelId} (${localRes.device.toUpperCase()})`,
        category: 'chat',
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        latencyMs: localRes.latencyMs,
      });

      await cacheSamayState(draft);
      reportLocalUsageBestEffort({
        model: `${localRes.modelId} (${localRes.device.toUpperCase()})`,
        category: 'chat',
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        latencyMs: localRes.latencyMs,
      });

      return {
        conversationId: conv.id,
        assistantMessage: assistantMsg,
        retrievedMemories: draft.memories.filter((m) => m.pinned).map((m) => m.title),
        state: draft,
      };
    };

    if (forceLocal) {
      return executeLocalChat();
    }

    try {
      const res = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversationId: params.conversationId,
          message: params.message,
          mood: params.mood,
          attachments: params.attachments ?? [],
          forceSearch: Boolean(params.forceSearch),
        }),
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Chat stream failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalPayload: {
        conversationId: string;
        assistantMessage: ChatMessage;
        retrievedMemories: string[];
        state: SamayState;
      } | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          const parsed = JSON.parse(dataStr);
          if (eventName === 'chunk' && typeof parsed.text === 'string') {
            params.onChunk(parsed.text);
          } else if (eventName === 'tone' && parsed.snapshot) {
            params.onTone?.(parsed.snapshot as ToneAdaptationSnapshot);
          } else if (eventName === 'error') {
            throw new Error(parsed.error || 'Streaming error from SAMAY Brain.');
          } else if (eventName === 'done') {
            finalPayload = parsed;
          }
        }
      }

      if (!finalPayload) {
        throw new Error('Stream ended before completion.');
      }
      void cacheSamayState(finalPayload.state);
      return finalPayload;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isQuotaError = /\b429\b|RESOURCE_EXHAUSTED|quota|rate[\s-]?limit/i.test(errMsg);
      if (isNetworkFailure(err)) {
        return executeLocalChat();
      }
      if (isQuotaError && currentAiMode === 'hybrid' && isLocalLlmLoaded(currentLocalModelId)) {
        return executeLocalChat(
          'Cloud Gemini quota limit reached — auto-routed to loaded on-device WebGPU LLM'
        );
      }
      throw err;
    }
  },

  // Workspace Folders, Subfolders & Files (including binary uploads & offline queue)
  createFileNode: (payload: {
    parentId: string | null;
    name: string;
    kind: 'folder' | 'file';
    content?: string;
    mimeType?: string;
    dataUrl?: string;
    sizeBytes?: number;
  }) =>
    offlineCapableMutation<{ node: WorkspaceNode; state: SamayState }>({
      label: `Create ${payload.kind} "${payload.name}"`,
      url: '/api/files',
      method: 'POST',
      body: payload,
      applyOptimistic: (draft) => {
        const node: WorkspaceNode = {
          id: `${payload.kind === 'folder' ? 'fld' : 'file'}-offline-${Date.now()}`,
          parentId: payload.parentId,
          name: payload.name,
          kind: payload.kind,
          content: payload.content,
          mimeType: payload.mimeType,
          dataUrl: payload.dataUrl,
          updatedAt: new Date().toISOString(),
          sizeBytes: payload.sizeBytes ?? (payload.content?.length || 0),
        };
        draft.files.push(node);
        return { node };
      },
    }),

  updateFileNode: (
    id: string,
    patch: { name?: string; content?: string; parentId?: string | null }
  ) =>
    offlineCapableMutation<{ state: SamayState }>({
      label: `Update file ${patch.name || id}`,
      url: `/api/files/${encodeURIComponent(id)}`,
      method: 'PATCH',
      body: patch,
      applyOptimistic: (draft) => {
        const target = draft.files.find((f) => f.id === id);
        if (target) {
          if (patch.name !== undefined) target.name = patch.name;
          if (patch.content !== undefined) {
            target.content = patch.content;
            target.sizeBytes = patch.content.length;
          }
          if (patch.parentId !== undefined) target.parentId = patch.parentId;
          target.updatedAt = new Date().toISOString();
        }
        return {};
      },
    }),

  bulkDeleteFiles: (ids: string[]) =>
    offlineCapableMutation<{ state: SamayState }>({
      label: `Delete ${ids.length} workspace item(s)`,
      url: '/api/files/bulk-delete',
      method: 'POST',
      body: { ids },
      applyOptimistic: (draft) => {
        const removeSet = new Set(ids);
        draft.files = draft.files.filter((f) => !removeSet.has(f.id));
        return {};
      },
    }),

  bulkMoveFiles: (ids: string[], targetParentId: string | null) =>
    jsonRequest<{ state: SamayState }>('/api/files/bulk-move', {
      method: 'POST',
      body: JSON.stringify({ ids, targetParentId }),
    }),

  // GitHub OAuth 2.0
  getGitHubAuthUrl: () =>
    jsonRequest<{
      configured: boolean;
      url?: string;
      redirectUri: string;
      message?: string;
    }>('/api/auth/github/url'),

  logoutGitHub: () =>
    jsonRequest<{ state: SamayState }>('/api/auth/github/logout', {
      method: 'POST',
    }),

  // User Profile & Social Media Connect
  updateProfile: (patch: Partial<UserProfile>) =>
    jsonRequest<{ state: SamayState }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  updateSocial: (
    id: string,
    patch: { handle?: string; url?: string; connected?: boolean }
  ) =>
    jsonRequest<{ state: SamayState }>(`/api/socials/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Direct Personal Website Projects & Content Publisher
  updateWebsiteConfig: (patch: Partial<WebsiteConfig>) =>
    jsonRequest<{ state: SamayState }>('/api/website/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  createWebsiteItem: (item: Partial<WebsiteContentItem>) =>
    jsonRequest<{ item: WebsiteContentItem; state: SamayState }>('/api/website/items', {
      method: 'POST',
      body: JSON.stringify(item),
    }),

  updateWebsiteItem: (id: string, patch: Partial<WebsiteContentItem>) =>
    jsonRequest<{ state: SamayState }>(`/api/website/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteWebsiteItem: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/website/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Hands-Free MediaRecorder Voice-to-Text + Open Jarvis × Kopila Command Router
  handsFreeVoice: (payload: {
    audioBase64?: string;
    mimeType?: string;
    language?: string;
    transcript?: string;
    speakReply?: boolean;
    persona?: 'auto' | 'kopila' | 'open-jarvis' | 'vibe-architect' | 'calm-companion';
    mood?: MoodMode;
    voiceName?: VoiceName;
  }) =>
    jsonRequest<{
      transcript: string;
      intent:
        | 'set_reminder'
        | 'open_camera'
        | 'check_inbox'
        | 'vibe_code'
        | 'open_files'
        | 'open_research'
        | 'open_settings'
        | 'open_agents'
        | 'toggle_theme'
        | 'toggle_stealth'
        | 'chat';
      spokenReply: string;
      detectedSituation?: string;
      adaptedTone?: string;
      autoCapturePhoto?: boolean;
      audioBase64?: string;
      audioMimeType?: string;
      state: SamayState;
    }>('/api/voice/handsfree', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Social Media Showcase & Project Promotion AI Generator
  generateSocialPost: (payload: {
    title: string;
    summary?: string;
    platform: 'x' | 'linkedin' | 'facebook' | 'instagram' | 'reddit' | 'whatsapp';
    tone: 'founder' | 'technical' | 'storytelling' | 'bilingual';
    demoUrl?: string;
    repoUrl?: string;
    tags?: string[];
  }) =>
    jsonRequest<{
      headline: string;
      postText: string;
      hashtags: string[];
      demoHighlights: string[];
      ctaLine: string;
    }>('/api/social/generate-post', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // AI Tone & Personality Manager
  updateToneConfig: (patch: {
    autoAdapt?: boolean;
    lockedStyle?: PersonalityStyle | null;
    empathyBoost?: boolean;
  }) =>
    jsonRequest<{ toneProfile: TonePersonalityConfig; state: SamayState }>('/api/tone/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  analyzeTone: (message: string, source: 'chat' | 'live-voice' | 'manual' = 'chat') =>
    jsonRequest<{
      snapshot: ToneAdaptationSnapshot;
      toneProfile: TonePersonalityConfig;
      state: SamayState;
    }>('/api/tone/analyze', {
      method: 'POST',
      body: JSON.stringify({ message, source }),
    }),

  // Public Shareable Link + Formatted Markdown Summary & Hashtags Generator
  createShareArtifact: (payload: {
    sourceType: SharedArtifact['sourceType'];
    sourceId: string;
    title: string;
    summary: string;
    rawContent?: string;
    tags?: string[];
    demoUrl?: string;
    repoUrl?: string;
    metadata?: SharedArtifact['metadata'];
  }) =>
    jsonRequest<{ share: SharedArtifact; publicUrl: string; state: SamayState }>('/api/shares', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Vibe Coding Studio (Open-Source Multi-Language Agentic Coding + Local WebGPU Offline Mode)
  async runVibeCode(payload: {
    prompt: string;
    targetFileIds: string[];
    modelId?: string;
    languageStack?: VibeLanguageStack;
    toolingMode?: VibeToolingMode;
  }): Promise<{ run: VibeCodeRun; state: SamayState }> {
    const isOfflineBrowser = typeof navigator !== 'undefined' && !navigator.onLine;
    const isHybridLocal =
      currentAiMode === 'hybrid' &&
      (isLocalLlmLoaded(currentLocalModelId) || isOfflineBrowser) &&
      payload.targetFileIds.length <= 2;
    const useLocal = currentAiMode === 'offline-only' || isOfflineBrowser || isHybridLocal;

    const executeLocalVibeCode = async () => {
      const cached = await getCachedSamayState();
      if (!cached) {
        throw new Error('No cached workspace found for local code analysis.');
      }
      const draft: SamayState = structuredClone(cached);
      const stack: VibeLanguageStack = payload.languageStack || 'typescript';
      const mode: VibeToolingMode = payload.toolingMode || 'implement';

      const localRes = await runLocalWebGpuCodeAnalysis({
        state: draft,
        prompt: payload.prompt,
        targetFileIds: payload.targetFileIds,
        languageStack: stack,
        toolingMode: mode,
        modelId: currentLocalModelId,
      });

      const now = new Date().toISOString();
      const run: VibeCodeRun = {
        id: `vibe-local-${Date.now()}`,
        prompt: payload.prompt,
        modelUsed: localRes.modelUsed,
        languageStack: stack,
        toolingMode: mode,
        plan: localRes.plan,
        summary: localRes.summary,
        proposedChanges: localRes.proposedChanges,
        applied: false,
        createdAt: now,
      };

      draft.vibeCodeRuns.unshift(run);
      draft.vibeCodeRuns = draft.vibeCodeRuns.slice(0, 20);
      recordLocalUsageInDraft(draft, {
        model: localRes.modelUsed,
        category: 'coding',
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        latencyMs: localRes.latencyMs,
      });

      await cacheSamayState(draft);
      reportLocalUsageBestEffort({
        model: localRes.modelUsed,
        category: 'coding',
        inputTokens: localRes.inputTokens,
        outputTokens: localRes.outputTokens,
        latencyMs: localRes.latencyMs,
      });

      return { run, state: draft };
    };

    if (useLocal) {
      return executeLocalVibeCode();
    }

    try {
      return await jsonRequest<{ run: VibeCodeRun; state: SamayState }>('/api/vibe-code/run', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (isNetworkFailure(err)) {
        return executeLocalVibeCode();
      }
      throw err;
    }
  },

  async applyVibeCodeRun(runId: string): Promise<{ appliedCount: number; state: SamayState }> {
    const isOfflineBrowser = typeof navigator !== 'undefined' && !navigator.onLine;
    if (runId.startsWith('vibe-local-') || currentAiMode === 'offline-only' || isOfflineBrowser) {
      const cached = await getCachedSamayState();
      if (!cached) throw new Error('No local workspace found to apply changes.');
      const draft: SamayState = structuredClone(cached);
      const run = draft.vibeCodeRuns.find((r) => r.id === runId);
      if (!run) throw new Error('Vibe coding run not found.');

      const now = new Date().toISOString();
      let appliedCount = 0;
      for (const change of run.proposedChanges) {
        const cleanName = change.path.split('/').filter(Boolean).pop()?.trim() || 'generated.txt';
        const existing =
          (change.fileId && draft.files.find((f) => f.id === change.fileId && f.kind === 'file')) ||
          draft.files.find((f) => f.kind === 'file' && f.name.toLowerCase() === cleanName.toLowerCase());

        if (existing) {
          existing.content = change.content;
          existing.sizeBytes = change.content.length;
          existing.updatedAt = now;
          appliedCount += 1;
          await enqueueOfflineAction({
            label: `Sync local edit "${existing.name}"`,
            url: `/api/files/${encodeURIComponent(existing.id)}`,
            method: 'PATCH',
            body: { content: change.content },
          });
        } else {
          draft.files.push({
            id: `file-local-${Date.now()}-${appliedCount}`,
            parentId: null,
            name: cleanName,
            kind: 'file',
            content: change.content,
            updatedAt: now,
            sizeBytes: change.content.length,
          });
          appliedCount += 1;
          await enqueueOfflineAction({
            label: `Sync new local file "${cleanName}"`,
            url: '/api/files',
            method: 'POST',
            body: { parentId: null, name: cleanName, kind: 'file', content: change.content },
          });
        }
      }
      run.applied = true;
      await cacheSamayState(draft);
      return { appliedCount, state: draft };
    }

    return jsonRequest<{ appliedCount: number; state: SamayState }>('/api/vibe-code/apply', {
      method: 'POST',
      body: JSON.stringify({ runId }),
    });
  },

  // Daily Free Models & App Update Sync
  async checkDailyUpdates(force = false): Promise<{ updateState: UpdateCheckState; state: SamayState }> {
    if (currentAiMode === 'offline-only') {
      const cached = await getCachedSamayState();
      if (cached) {
        return { updateState: cached.updateState, state: cached };
      }
    }
    return jsonRequest<{ updateState: UpdateCheckState; state: SamayState }>(
      `/api/updates/check${force ? '?force=1' : ''}`
    );
  },

  // Reminders (offline-queued when disconnected)
  createReminder: (payload: {
    title: string;
    dueAt: string;
    repeat?: 'none' | 'daily' | 'weekly';
    source?: 'manual' | 'voice';
  }) =>
    offlineCapableMutation<{ reminder: ReminderItem; state: SamayState }>({
      label: `Add reminder "${payload.title}"`,
      url: '/api/reminders',
      method: 'POST',
      body: payload,
      applyOptimistic: (draft) => {
        const reminder: ReminderItem = {
          id: `rem-offline-${Date.now()}`,
          title: payload.title,
          dueAt: payload.dueAt,
          repeat: payload.repeat ?? 'none',
          completed: false,
          triggered: false,
          source: payload.source ?? 'manual',
          createdAt: new Date().toISOString(),
        };
        draft.reminders.unshift(reminder);
        return { reminder };
      },
    }),

  updateReminder: (id: string, patch: Partial<ReminderItem>) =>
    offlineCapableMutation<{ state: SamayState }>({
      label: `Update reminder`,
      url: `/api/reminders/${encodeURIComponent(id)}`,
      method: 'PATCH',
      body: patch,
      applyOptimistic: (draft) => {
        const r = draft.reminders.find((x) => x.id === id);
        if (r) Object.assign(r, patch);
        return {};
      },
    }),

  deleteReminder: (id: string) =>
    offlineCapableMutation<{ state: SamayState }>({
      label: `Delete reminder`,
      url: `/api/reminders/${encodeURIComponent(id)}`,
      method: 'DELETE',
      applyOptimistic: (draft) => {
        draft.reminders = draft.reminders.filter((x) => x.id !== id);
        return {};
      },
    }),

  // Private Sandboxed Inbox (Emails & Messages)
  addSandboxMessage: (payload: {
    channel: 'email' | 'message';
    sender: string;
    subject: string;
    body: string;
  }) =>
    jsonRequest<{ message: SandboxMessage; state: SamayState }>('/api/sandbox-inbox', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  summarizeSandboxInbox: () =>
    jsonRequest<{ summary: string; state: SamayState }>('/api/sandbox-inbox/summarize', {
      method: 'POST',
    }),

  deleteSandboxMessage: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/sandbox-inbox/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  analyzeSandboxMessage: (id: string) =>
    jsonRequest<{ notification?: ScheduledNotification; state: SamayState }>(
      `/api/sandbox-inbox/${encodeURIComponent(id)}/analyze`,
      { method: 'POST' }
    ),

  // Background Email/Message API Polling Service & Scheduled Notifications
  addPollSource: (payload: {
    name: string;
    channel: 'email' | 'message';
    endpointUrl: string;
    intervalSeconds: number;
    authHeaderName?: string;
    authToken?: string;
    authEnvVar?: string;
  }) =>
    jsonRequest<{ source: MessagePollSource; state: SamayState }>('/api/polling/sources', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePollSource: (
    id: string,
    patch: { enabled?: boolean; intervalSeconds?: number; name?: string }
  ) =>
    jsonRequest<{ state: SamayState }>(`/api/polling/sources/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deletePollSource: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/polling/sources/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  togglePolling: (enabled: boolean) =>
    jsonRequest<{ state: SamayState }>('/api/polling/toggle', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  runPollNow: (sourceId?: string) =>
    jsonRequest<{ importedCount: number; scheduledCount: number; errors: string[]; state: SamayState }>(
      '/api/polling/run',
      {
        method: 'POST',
        body: JSON.stringify({ sourceId }),
      }
    ),

  updateNotification: (id: string, patch: { delivered?: boolean; dismissed?: boolean }) =>
    jsonRequest<{ state: SamayState }>(`/api/notifications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteNotification: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/notifications/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Privacy Consent & Stealth Mode
  updatePrivacyConsent: (patch: Partial<PrivacyConsentSettings>) =>
    jsonRequest<{ state: SamayState }>('/api/privacy', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  // Camera Photo Capture + Vision Analysis
  captureCameraPhoto: (payload: { imageDataUrl: string; prompt?: string }) =>
    jsonRequest<{ node: WorkspaceNode; analysis: string; state: SamayState }>(
      '/api/camera/capture',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  runOrchestration: async (objective: string, selectedAgentIds: string[]) => {
    if (currentAiMode === 'offline-only') {
      throw new Error(
        'Multi-agent cloud orchestration is paused in Offline-Only mode. Switch to Hybrid or Cloud-First in Settings, or use Chat / Vibe Coding locally via WebGPU.'
      );
    }
    return jsonRequest<{ run: HarnessRun; state: SamayState }>('/api/orchestrate', {
      method: 'POST',
      body: JSON.stringify({ objective, selectedAgentIds }),
    });
  },

  runResearch: async (payload: {
    question: string;
    scope: string;
    citationStyle: 'APA 7' | 'IEEE' | 'Markdown';
    urls: string[];
  }) => {
    if (currentAiMode === 'offline-only') {
      throw new Error(
        'Live Google Search research is disabled in Offline-Only mode to guarantee zero cloud traffic. Switch to Hybrid or Cloud-First in Settings to run web research.'
      );
    }
    return jsonRequest<{ report: ResearchReport; state: SamayState }>('/api/research', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  transcribeAudio: (audioBase64: string, mimeType: string, language: string) =>
    jsonRequest<{ transcript: string }>('/api/voice/transcribe', {
      method: 'POST',
      body: JSON.stringify({ audioBase64, mimeType, language }),
    }),

  synthesizeSpeech: (text: string, voiceName: VoiceName, mood: MoodMode) =>
    jsonRequest<{ audioBase64: string; mimeType: string }>('/api/voice/speak', {
      method: 'POST',
      body: JSON.stringify({ text, voiceName, mood }),
    }),

  createMemory: (memory: Partial<MemoryItem>) =>
    jsonRequest<{ state: SamayState }>('/api/memories', {
      method: 'POST',
      body: JSON.stringify(memory),
    }),

  updateMemory: (id: string, patch: Partial<MemoryItem>) =>
    jsonRequest<{ state: SamayState }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteMemory: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createSkill: (skill: Partial<SkillItem>) =>
    jsonRequest<{ state: SamayState }>('/api/skills', {
      method: 'POST',
      body: JSON.stringify(skill),
    }),

  toggleSkill: (id: string, enabled: boolean) =>
    jsonRequest<{ state: SamayState }>(`/api/skills/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  registerMcp: (payload: {
    name: string;
    endpoint: string;
    transport: 'stdio' | 'sse' | 'streamable-http';
    scope: 'local' | 'remote';
    description: string;
  }) =>
    jsonRequest<{ state: SamayState }>('/api/mcp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMcp: (
    id: string,
    patch: { status?: string; toolName?: string; allowed?: boolean }
  ) =>
    jsonRequest<{ state: SamayState }>(`/api/mcp/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  createAutomation: (payload: {
    name: string;
    schedule: string;
    intervalMinutes: number;
    prompt: string;
    agentId?: string;
  }) =>
    jsonRequest<{ job: SamayState['automations'][0]; state: SamayState }>('/api/automations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runAutomation: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/automations/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),

  toggleAutomation: (id: string, enabled: boolean) =>
    jsonRequest<{ state: SamayState }>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  deleteAutomation: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  decideApproval: (id: string, decision: 'approved' | 'denied') =>
    jsonRequest<{ state: SamayState }>(`/api/approvals/${encodeURIComponent(id)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  createProject: (name: string, goal: string, summary?: string) =>
    jsonRequest<{ state: SamayState }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, goal, summary }),
    }),

  setActiveProject: (projectId: string | null) =>
    jsonRequest<{ state: SamayState }>('/api/projects/active', {
      method: 'PATCH',
      body: JSON.stringify({ projectId }),
    }),

  updateSettings: (patch: Partial<SamaySettings>) => {
    if (patch.aiOperationMode) {
      currentAiMode = patch.aiOperationMode;
    }
    if (patch.localModelId) {
      currentLocalModelId = patch.localModelId;
    }
    return offlineCapableMutation<{ state: SamayState }>({
      label: 'Save SAMAY settings',
      url: '/api/settings',
      method: 'PATCH',
      body: patch,
      applyOptimistic: (draft) => {
        draft.settings = {
          ...draft.settings,
          ...patch,
          routingModels: {
            ...draft.settings.routingModels,
            ...(patch.routingModels || {}),
          },
          hybridRouting: {
            ...draft.settings.hybridRouting,
            ...(patch.hybridRouting || {}),
          },
          userProfile: {
            ...draft.settings.userProfile,
            ...(patch.userProfile || {}),
          },
        };
        return {};
      },
    });
  },

  // BYOK Multi-Key Pool, Live Validation & Query-Aware Routing Preview
  getByokStatus: () => jsonRequest<{ byok: ByokConfigSummary }>('/api/byok/status'),

  addByokKey: (payload: {
    provider: ByokProvider;
    label: string;
    apiKey: string;
    validateNow?: boolean;
  }) =>
    jsonRequest<{
      key: ByokKeySummary;
      validation: ByokValidationResult | null;
      byok: ByokConfigSummary;
    }>('/api/byok/keys', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateByokKey: (id: string, patch: { label?: string; enabled?: boolean; priority?: number }) =>
    jsonRequest<{ key: ByokKeySummary; byok: ByokConfigSummary }>(
      `/api/byok/keys/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),

  deleteByokKey: (id: string) =>
    jsonRequest<{ byok: ByokConfigSummary }>(`/api/byok/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  validateByokKey: (id: string) =>
    jsonRequest<{ validation: ByokValidationResult; byok: ByokConfigSummary }>(
      `/api/byok/keys/${encodeURIComponent(id)}/validate`,
      {
        method: 'POST',
      }
    ),

  validateAllByokKeys: () =>
    jsonRequest<{ results: ByokValidationResult[]; byok: ByokConfigSummary }>(
      '/api/byok/validate-all',
      {
        method: 'POST',
      }
    ),

  previewQueryRouting: (query: string, hasAttachment = false) =>
    jsonRequest<{ preview: RoutingPreviewResult }>('/api/routing/preview', {
      method: 'POST',
      body: JSON.stringify({ query, hasAttachment }),
    }),
};
