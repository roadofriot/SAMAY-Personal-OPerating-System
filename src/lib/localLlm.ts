import { useEffect, useState } from 'react';
import type {
  ChatMessage,
  MoodMode,
  SamayState,
  VibeCodeProposedChange,
  VibeLanguageStack,
  VibeToolingMode,
} from '../../shared/types';

export interface LocalModelCatalogEntry {
  id: string;
  label: string;
  sizeHint: string;
  specialty: string;
}

export const LOCAL_WEBGPU_MODELS: LocalModelCatalogEntry[] = [
  {
    id: 'onnx-community/Qwen2.5-0.5B-Instruct',
    label: 'Qwen 2.5 0.5B Instruct (ONNX q4f16)',
    sizeHint: '~350 MB',
    specialty: 'Fast balanced local chat & general reasoning',
  },
  {
    id: 'onnx-community/Qwen2.5-Coder-0.5B-Instruct',
    label: 'Qwen 2.5 Coder 0.5B Instruct (ONNX q4f16)',
    sizeHint: '~350 MB',
    specialty: 'Specialized offline code analysis & generation',
  },
  {
    id: 'onnx-community/SmolLM2-360M-Instruct',
    label: 'SmolLM2 360M Instruct (ONNX q4f16)',
    sizeHint: '~240 MB',
    specialty: 'Ultra-lightweight for mobile & low-RAM devices',
  },
];

export type LocalEngineStatus = 'idle' | 'loading' | 'ready' | 'generating' | 'error';

export interface LocalLlmSnapshot {
  status: LocalEngineStatus;
  modelId: string;
  loadedModelId: string | null;
  device: 'webgpu' | 'wasm' | 'detecting';
  webgpuSupported: boolean | null;
  progress: number;
  statusMessage: string;
  error: string | null;
}

let snapshot: LocalLlmSnapshot = {
  status: 'idle',
  modelId: LOCAL_WEBGPU_MODELS[0].id,
  loadedModelId: null,
  device: 'detecting',
  webgpuSupported: null,
  progress: 0,
  statusMessage: 'Not loaded yet — download once to cache locally for offline WebGPU inference.',
  error: null,
};

const listeners = new Set<(s: LocalLlmSnapshot) => void>();
let worker: Worker | null = null;

interface PendingGeneration {
  onToken?: (chunk: string) => void;
  resolve: (res: {
    text: string;
    modelId: string;
    device: 'webgpu' | 'wasm';
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
  }) => void;
  reject: (err: Error) => void;
}

interface PendingLoad {
  resolve: (res: { modelId: string; device: 'webgpu' | 'wasm' }) => void;
  reject: (err: Error) => void;
}

const pendingGenerations = new Map<string, PendingGeneration>();
const pendingLoads = new Map<string, PendingLoad>();

function emit(patch: Partial<LocalLlmSnapshot>) {
  snapshot = { ...snapshot, ...patch };
  for (const fn of listeners) {
    fn(snapshot);
  }
}

function getOrCreateWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('../workers/localLlmWorker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (
    event: MessageEvent<{
      type: string;
      requestId?: string;
      status?: LocalEngineStatus;
      modelId?: string;
      loadedModelId?: string | null;
      device?: 'webgpu' | 'wasm';
      webgpuSupported?: boolean;
      progress?: number;
      message?: string;
      text?: string;
      latencyMs?: number;
      inputTokens?: number;
      outputTokens?: number;
      error?: string;
    }>
  ) => {
    const msg = event.data;
    if (!msg?.type) return;

    switch (msg.type) {
      case 'CAPABILITY':
        emit({
          webgpuSupported: Boolean(msg.webgpuSupported),
          device: msg.device ?? (msg.webgpuSupported ? 'webgpu' : 'wasm'),
          loadedModelId: msg.loadedModelId ?? snapshot.loadedModelId,
        });
        break;
      case 'STATUS':
        emit({
          status: msg.status ?? 'loading',
          modelId: msg.modelId ?? snapshot.modelId,
          device: msg.device ?? snapshot.device,
          webgpuSupported:
            typeof msg.webgpuSupported === 'boolean'
              ? msg.webgpuSupported
              : snapshot.webgpuSupported,
          progress: typeof msg.progress === 'number' ? msg.progress : snapshot.progress,
          statusMessage: msg.message ?? snapshot.statusMessage,
          error: null,
        });
        break;
      case 'PROGRESS':
        emit({
          status: 'loading',
          modelId: msg.modelId ?? snapshot.modelId,
          device: msg.device ?? snapshot.device,
          progress: typeof msg.progress === 'number' ? msg.progress : snapshot.progress,
          statusMessage: msg.message ?? snapshot.statusMessage,
        });
        break;
      case 'READY':
        emit({
          status: 'ready',
          modelId: msg.modelId ?? snapshot.modelId,
          loadedModelId: msg.modelId ?? snapshot.modelId,
          device: msg.device ?? snapshot.device,
          webgpuSupported:
            typeof msg.webgpuSupported === 'boolean'
              ? msg.webgpuSupported
              : snapshot.webgpuSupported,
          progress: 100,
          statusMessage: `Ready on ${(msg.device ?? 'webgpu').toUpperCase()} · Cached locally for offline inference.`,
          error: null,
        });
        break;
      case 'LOAD_DONE': {
        const pending = msg.requestId ? pendingLoads.get(msg.requestId) : undefined;
        if (pending && msg.requestId) {
          pendingLoads.delete(msg.requestId);
          pending.resolve({
            modelId: msg.modelId || snapshot.modelId,
            device: msg.device || 'wasm',
          });
        }
        break;
      }
      case 'UNLOADED':
        emit({
          status: 'idle',
          loadedModelId: null,
          progress: 0,
          statusMessage: 'Model unloaded from GPU/RAM. Cached weights remain in browser storage.',
          error: null,
        });
        break;
      case 'GENERATION_START':
        emit({
          status: 'generating',
          statusMessage: `Generating locally on ${(msg.device ?? 'webgpu').toUpperCase()}...`,
        });
        break;
      case 'TOKEN': {
        const gen = msg.requestId ? pendingGenerations.get(msg.requestId) : undefined;
        if (gen && typeof msg.text === 'string') {
          gen.onToken?.(msg.text);
        }
        break;
      }
      case 'GENERATION_DONE': {
        emit({
          status: 'ready',
          statusMessage: `Ready on ${(msg.device ?? 'webgpu').toUpperCase()} · Cached locally for offline inference.`,
        });
        const gen = msg.requestId ? pendingGenerations.get(msg.requestId) : undefined;
        if (gen && msg.requestId) {
          pendingGenerations.delete(msg.requestId);
          gen.resolve({
            text: msg.text || '',
            modelId: msg.modelId || snapshot.modelId,
            device: msg.device || 'wasm',
            latencyMs: msg.latencyMs || 120,
            inputTokens: msg.inputTokens || 20,
            outputTokens: msg.outputTokens || 20,
          });
        }
        break;
      }
      case 'ERROR': {
        const errMsg = msg.error || 'Local WebGPU engine error.';
        emit({
          status: snapshot.loadedModelId ? 'ready' : 'error',
          error: errMsg,
          statusMessage: errMsg,
        });
        if (msg.requestId) {
          const gen = pendingGenerations.get(msg.requestId);
          if (gen) {
            pendingGenerations.delete(msg.requestId);
            gen.reject(new Error(errMsg));
          }
          const ld = pendingLoads.get(msg.requestId);
          if (ld) {
            pendingLoads.delete(msg.requestId);
            ld.reject(new Error(errMsg));
          }
        }
        break;
      }
    }
  };

  worker.postMessage({ type: 'CHECK_CAPABILITY' });
  return worker;
}

export function getLocalLlmSnapshot(): LocalLlmSnapshot {
  return snapshot;
}

export function isLocalLlmLoaded(modelId?: string): boolean {
  if (!snapshot.loadedModelId) return false;
  if (modelId && snapshot.loadedModelId !== modelId) return false;
  return snapshot.status === 'ready' || snapshot.status === 'generating';
}

export function loadLocalModel(
  modelId: string = snapshot.modelId
): Promise<{ modelId: string; device: 'webgpu' | 'wasm' }> {
  const w = getOrCreateWorker();
  const requestId = `load-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  emit({ modelId, error: null });

  return new Promise((resolve, reject) => {
    pendingLoads.set(requestId, { resolve, reject });
    w.postMessage({ type: 'LOAD_MODEL', requestId, modelId });
  });
}

export function unloadLocalModel(): void {
  if (!worker) return;
  worker.postMessage({ type: 'UNLOAD_MODEL' });
}

export function abortLocalGeneration(): void {
  if (!worker) return;
  worker.postMessage({ type: 'ABORT' });
}

export function useLocalLlmStatus() {
  const [state, setState] = useState<LocalLlmSnapshot>(snapshot);

  useEffect(() => {
    listeners.add(setState);
    if (typeof Worker !== 'undefined') {
      getOrCreateWorker();
    }
    setState(snapshot);
    return () => {
      listeners.delete(setState);
    };
  }, []);

  return {
    ...state,
    loadModel: loadLocalModel,
    unloadModel: unloadLocalModel,
    abortGeneration: abortLocalGeneration,
  };
}

function generateLocalHeuristicFallback(prompt: string): string {
  return [
    `Running in **Local Offline Mode** (no cloud API called).`,
    ``,
    `Your on-device WebGPU model (**${snapshot.modelId}**) has not been cached in browser storage yet, so I couldn't download its ONNX weights while disconnected.`,
    ``,
    `**Quick setup (1-time while online):**`,
    `1. Open **Settings → AI Operation Mode & Local WebGPU Engine**.`,
    `2. Click **Download & Load to WebGPU** once to cache the weights in your browser.`,
    `3. After caching completes, switch to **Offline-Only** or disconnect your internet anytime — full local chat and code analysis will run directly on your device.`,
    ``,
    `_(Saved your message: "${prompt.slice(0, 120)}")_`,
  ].join('\n');
}

export async function runLocalWebGpuChat(params: {
  state: SamayState;
  history: ChatMessage[];
  message: string;
  mood: MoodMode;
  modelId?: string;
  onChunk: (text: string) => void;
}): Promise<{
  fullText: string;
  modelId: string;
  device: 'webgpu' | 'wasm';
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
}> {
  const targetModel = params.modelId || params.state.settings.localModelId || LOCAL_WEBGPU_MODELS[0].id;
  const startedAt = Date.now();

  const activeProject = params.state.projects.find((p) => p.id === params.state.activeProjectId);
  const pinnedMemories = params.state.memories
    .filter((m) => m.pinned)
    .slice(0, 3)
    .map((m) => `- ${m.title}: ${m.content}`)
    .join('\n');

  const systemContent = [
    `You are SAMAY running 100% locally on-device via WebGPU Transformers.js.`,
    `User: ${params.state.settings.userProfile.name} (${params.state.settings.userProfile.role}). Mood: ${params.mood}.`,
    activeProject ? `Active Project: ${activeProject.name} — ${activeProject.goal}` : '',
    pinnedMemories ? `Key Memories:\n${pinnedMemories}` : '',
    `Be concise, accurate, helpful, and use clean Markdown for code snippets.`,
  ]
    .filter(Boolean)
    .join('\n');

  const chatMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemContent },
    ...params.history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: m.content.slice(0, 1000),
    })),
    { role: 'user', content: params.message },
  ];

  const w = getOrCreateWorker();
  const requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  try {
    const res = await new Promise<{
      text: string;
      modelId: string;
      device: 'webgpu' | 'wasm';
      latencyMs: number;
      inputTokens: number;
      outputTokens: number;
    }>((resolve, reject) => {
      pendingGenerations.set(requestId, {
        onToken: params.onChunk,
        resolve,
        reject,
      });
      w.postMessage({
        type: 'GENERATE',
        requestId,
        modelId: targetModel,
        messages: chatMessages,
        maxNewTokens: 384,
        temperature: 0.4,
      });
    });

    return {
      fullText: res.text,
      modelId: res.modelId,
      device: res.device,
      latencyMs: res.latencyMs,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
    };
  } catch {
    const fallback = generateLocalHeuristicFallback(params.message);
    params.onChunk(fallback);
    return {
      fullText: fallback,
      modelId: `${targetModel} (uncached-fallback)`,
      device: 'wasm',
      latencyMs: Math.max(5, Date.now() - startedAt),
      inputTokens: Math.max(12, Math.round(params.message.length / 4)),
      outputTokens: Math.round(fallback.length / 4),
    };
  }
}

const STACK_EXTENSIONS: Record<VibeLanguageStack, string> = {
  python: 'py',
  java: 'java',
  flutter: 'dart',
  typescript: 'ts',
  react: 'tsx',
  go: 'go',
  rust: 'rs',
  sql: 'sql',
  fullstack: 'ts',
};

function parseCodeAnalysisOutput(
  rawText: string,
  stack: VibeLanguageStack,
  prompt: string,
  targetFiles: Array<{ id: string; name: string }>
): {
  plan: string[];
  summary: string;
  proposedChanges: VibeCodeProposedChange[];
} {
  // 1. Try direct JSON extraction if model complied with JSON format
  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as {
        plan?: string[];
        summary?: string;
        proposedChanges?: VibeCodeProposedChange[];
      };
      if (Array.isArray(parsed.proposedChanges) && parsed.proposedChanges.length > 0) {
        return {
          plan: Array.isArray(parsed.plan) && parsed.plan.length > 0
            ? parsed.plan
            : ['Analyzed code locally on-device using WebGPU Transformers.js.'],
          summary: parsed.summary || 'Completed local WebGPU code analysis.',
          proposedChanges: parsed.proposedChanges,
        };
      }
    } catch {
      // fall through to code-block extraction
    }
  }

  // 2. Extract fenced code blocks cleanly
  const proposedChanges: VibeCodeProposedChange[] = [];
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  let blockIdx = 0;

  while ((match = codeBlockRegex.exec(rawText)) !== null) {
    const langHint = (match[1] || '').toLowerCase();
    const code = match[2].trim();
    if (!code) continue;
    blockIdx += 1;
    const ext =
      langHint === 'python' || langHint === 'py'
        ? 'py'
        : langHint === 'java'
        ? 'java'
        : langHint === 'dart'
        ? 'dart'
        : langHint === 'tsx'
        ? 'tsx'
        : langHint === 'ts' || langHint === 'typescript'
        ? 'ts'
        : langHint === 'go'
        ? 'go'
        : langHint === 'rust' || langHint === 'rs'
        ? 'rs'
        : langHint === 'sql'
        ? 'sql'
        : STACK_EXTENSIONS[stack] || 'txt';

    const existingTarget = blockIdx === 1 ? targetFiles[0] : undefined;
    proposedChanges.push({
      fileId: existingTarget?.id,
      path: existingTarget ? existingTarget.name : `local-${stack}-solution-${blockIdx}.${ext}`,
      action: existingTarget ? 'update' : 'create',
      content: code,
      reason: `Generated locally via on-device WebGPU model for "${prompt.slice(0, 60)}"`,
    });
  }

  // Extract concise summary lines outside code fences
  const proseOnly = rawText.replace(/```[\s\S]*?```/g, '').trim();
  const proseLines = proseOnly
    .split('\n')
    .map((l) => l.replace(/^[-*\d.)\s]+/, '').trim())
    .filter((l) => l.length > 8);

  if (proposedChanges.length === 0) {
    proposedChanges.push({
      path: `local-${stack}-analysis.md`,
      action: 'create',
      content: `# Local WebGPU Code Analysis (${stack.toUpperCase()})\n\n**Prompt:** ${prompt}\n\n${rawText.trim()}`,
      reason: 'Saved local on-device code analysis report',
    });
  }

  return {
    plan:
      proseLines.slice(0, 3).length > 0
        ? proseLines.slice(0, 3)
        : [
            `Inspected ${targetFiles.length || 0} workspace file(s) locally on-device`,
            `Generated ${stack.toUpperCase()} analysis via Transformers.js WebGPU`,
          ],
    summary:
      proseLines[0] ||
      `Completed local on-device ${stack.toUpperCase()} code analysis with ${proposedChanges.length} file proposal(s).`,
    proposedChanges,
  };
}

export async function runLocalWebGpuCodeAnalysis(params: {
  state: SamayState;
  prompt: string;
  targetFileIds: string[];
  languageStack: VibeLanguageStack;
  toolingMode: VibeToolingMode;
  modelId?: string;
}): Promise<{
  modelUsed: string;
  device: 'webgpu' | 'wasm';
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  plan: string[];
  summary: string;
  proposedChanges: VibeCodeProposedChange[];
}> {
  const targetModel = params.modelId || params.state.settings.localModelId || LOCAL_WEBGPU_MODELS[0].id;
  const contextFiles = params.state.files
    .filter((f) => f.kind === 'file' && !f.dataUrl)
    .filter((f) =>
      params.targetFileIds.length > 0 ? params.targetFileIds.includes(f.id) : true
    )
    .slice(0, 3);

  const filesSnippet = contextFiles
    .map((f) => `FILE: ${f.name}\n\`\`\`\n${(f.content || '').slice(0, 1200)}\n\`\`\``)
    .join('\n\n');

  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    {
      role: 'system',
      content: `You are SAMAY Local WebGPU Code Analyst running offline on-device.
Language Stack: ${params.languageStack.toUpperCase()}. Engineering Mode: ${params.toolingMode.toUpperCase()}.
First give 2-3 brief bullet points explaining your analysis/plan, then output clean runnable code inside a fenced markdown code block (\`\`\`${STACK_EXTENSIONS[params.languageStack]}).`,
    },
    {
      role: 'user',
      content: `${filesSnippet ? `Workspace files:\n${filesSnippet}\n\n` : ''}Task: ${params.prompt}`,
    },
  ];

  const w = getOrCreateWorker();
  const requestId = `code-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const startedAt = Date.now();

  try {
    const res = await new Promise<{
      text: string;
      modelId: string;
      device: 'webgpu' | 'wasm';
      latencyMs: number;
      inputTokens: number;
      outputTokens: number;
    }>((resolve, reject) => {
      pendingGenerations.set(requestId, { resolve, reject });
      w.postMessage({
        type: 'GENERATE',
        requestId,
        modelId: targetModel,
        messages,
        maxNewTokens: 512,
        temperature: 0.2,
      });
    });

    const parsed = parseCodeAnalysisOutput(
      res.text,
      params.languageStack,
      params.prompt,
      contextFiles.map((f) => ({ id: f.id, name: f.name }))
    );

    return {
      modelUsed: `${res.modelId} (Local ${res.device.toUpperCase()})`,
      device: res.device,
      latencyMs: res.latencyMs,
      inputTokens: res.inputTokens,
      outputTokens: res.outputTokens,
      ...parsed,
    };
  } catch {
    // Deterministic offline static analyzer fallback if ONNX weights aren't cached yet
    const analyzedNotes = contextFiles.map((f) => {
      const lines = (f.content || '').split('\n').length;
      const todos = ((f.content || '').match(/TODO|FIXME/g) || []).length;
      return `- **${f.name}** (${f.language || 'text'}, ${lines} lines${todos > 0 ? `, ${todos} TODO/FIXME marker(s)` : ''})`;
    });
    const reportBody = [
      `# Offline Static Code Analysis (${params.languageStack.toUpperCase()})`,
      ``,
      `**Mode:** ${params.toolingMode} · **Prompt:** ${params.prompt}`,
      ``,
      `## Inspected Files`,
      analyzedNotes.length > 0 ? analyzedNotes.join('\n') : '- No workspace files selected.',
      ``,
      `## Next Step for Full On-Device LLM Generation`,
      `Load **${targetModel}** once in **Settings → Local WebGPU Engine** while online so Transformers.js caches the ONNX weights in your browser for full offline code synthesis.`,
    ].join('\n');

    return {
      modelUsed: 'samay-local-static-analyzer (Offline)',
      device: 'wasm',
      latencyMs: Math.max(4, Date.now() - startedAt),
      inputTokens: Math.max(12, Math.round(params.prompt.length / 4)),
      outputTokens: Math.round(reportBody.length / 4),
      plan: [
        'Detected Offline-Only mode with uncached ONNX model weights',
        `Performed local static inspection across ${contextFiles.length} workspace file(s)`,
      ],
      summary:
        'Completed local static code inspection offline. Cache a Transformers.js WebGPU model once in Settings for full generative coding offline.',
      proposedChanges: [
        {
          path: `offline-${params.languageStack}-report.md`,
          action: 'create',
          content: reportBody,
          reason: 'Offline local code inspection summary',
        },
      ],
    };
  }
}
