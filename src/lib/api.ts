import type {
  AttachmentPayload,
  ChatMessage,
  HarnessRun,
  MemoryItem,
  MessagePollSource,
  MoodMode,
  PrivacyConsentSettings,
  ReminderItem,
  ResearchReport,
  SamaySettings,
  SamayState,
  SandboxMessage,
  ScheduledNotification,
  SkillItem,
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
  async getState(): Promise<SamayState> {
    try {
      const fresh = await jsonRequest<SamayState>('/api/state');
      void cacheSamayState(fresh);
      return fresh;
    } catch (err) {
      const cached = await getCachedSamayState();
      if (cached) return cached;
      throw err;
    }
  },

  createConversation: (title?: string) =>
    jsonRequest<{ conversation: SamayState['conversations'][0]; state: SamayState }>(
      '/api/conversations',
      { method: 'POST', body: JSON.stringify({ title }) }
    ),

  deleteConversation: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  async streamChat(params: {
    conversationId: string;
    message: string;
    mood: MoodMode;
    attachments?: AttachmentPayload[];
    forceSearch?: boolean;
    onChunk: (text: string) => void;
  }): Promise<{
    conversationId: string;
    assistantMessage: ChatMessage;
    retrievedMemories: string[];
    state: SamayState;
  }> {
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
    return finalPayload;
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

  // Hands-Free MediaRecorder Voice-to-Text + Command Router
  handsFreeVoice: (payload: {
    audioBase64?: string;
    mimeType?: string;
    language?: string;
    transcript?: string;
    speakReply?: boolean;
  }) =>
    jsonRequest<{
      transcript: string;
      intent: 'set_reminder' | 'open_camera' | 'check_inbox' | 'vibe_code' | 'chat';
      spokenReply: string;
      autoCapturePhoto?: boolean;
      audioBase64?: string;
      audioMimeType?: string;
      state: SamayState;
    }>('/api/voice/handsfree', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Vibe Coding Studio (Open-Source Multi-Language Agentic Coding)
  runVibeCode: (payload: {
    prompt: string;
    targetFileIds: string[];
    modelId?: string;
    languageStack?: VibeLanguageStack;
    toolingMode?: VibeToolingMode;
  }) =>
    jsonRequest<{ run: VibeCodeRun; state: SamayState }>('/api/vibe-code/run', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  applyVibeCodeRun: (runId: string) =>
    jsonRequest<{ appliedCount: number; state: SamayState }>('/api/vibe-code/apply', {
      method: 'POST',
      body: JSON.stringify({ runId }),
    }),

  // Daily Free Models & App Update Sync
  checkDailyUpdates: (force = false) =>
    jsonRequest<{ updateState: UpdateCheckState; state: SamayState }>(
      `/api/updates/check${force ? '?force=1' : ''}`
    ),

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

  runOrchestration: (objective: string, selectedAgentIds: string[]) =>
    jsonRequest<{ run: HarnessRun; state: SamayState }>('/api/orchestrate', {
      method: 'POST',
      body: JSON.stringify({ objective, selectedAgentIds }),
    }),

  runResearch: (payload: {
    question: string;
    scope: string;
    citationStyle: 'APA 7' | 'IEEE' | 'Markdown';
    urls: string[];
  }) =>
    jsonRequest<{ report: ResearchReport; state: SamayState }>('/api/research', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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

  runAutomation: (id: string) =>
    jsonRequest<{ state: SamayState }>(`/api/automations/${encodeURIComponent(id)}/run`, {
      method: 'POST',
    }),

  toggleAutomation: (id: string, enabled: boolean) =>
    jsonRequest<{ state: SamayState }>(`/api/automations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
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

  updateSettings: (patch: Partial<SamaySettings>) =>
    offlineCapableMutation<{ state: SamayState }>({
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
          userProfile: {
            ...draft.settings.userProfile,
            ...(patch.userProfile || {}),
          },
        };
        return {};
      },
    }),
};
