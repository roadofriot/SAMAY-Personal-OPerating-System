import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import express from 'express';
import path from 'path';
import {
  Modality,
  Type,
  type FunctionDeclaration,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  AttachmentPayload,
  ChatMessage,
  FreeModelInfo,
  MemoryItem,
  MessagePollSource,
  MoodMode,
  PersonalityStyle,
  PrivacyConsentSettings,
  ReminderItem,
  SandboxMessage,
  SharedArtifact,
  SkillItem,
  ToneAdaptationSnapshot,
  UserProfile,
  VibeCodeRun,
  VibeLanguageStack,
  VibeToolingMode,
  VoiceName,
  WebsiteConfig,
  WebsiteContentItem,
  WebsiteItemKind,
  WorkspaceNode,
} from './shared/types.ts';
import {
  analyzeCameraCapture,
  analyzeToneAndPersonality,
  assembleSystemContext,
  executeAutomationJob,
  formatGeminiApiError,
  generateShareableSummaryAndHashtags,
  generateSocialPromoPack,
  getGeminiBetaClient,
  getGeminiClient,
  getGeminiHttpStatus,
  JARVIS_PERSONA_INSTRUCTIONS,
  PERSONALITY_STYLE_GUIDANCE,
  previewQueryRouting,
  processHandsFreeVoiceCommand,
  runGroundedResearch,
  runHarnessOrchestration,
  runVibeCodingAgent,
  streamSamayChat,
  synthesizeVoiceSpeech,
  transcribeVoiceAudio,
  withGeminiRetryAndFallback,
  type JarvisPersonaId,
} from './server/gemini.ts';
import {
  addByokKey,
  deleteByokKey,
  getByokSummary,
  updateByokKey,
  validateAllByokKeys,
  validateByokKey,
} from './server/byokVault.ts';
import {
  deletePollSourceToken,
  isValidEnvVarName,
  pollSingleSource,
  setPollSourceToken,
  startBackgroundPoller,
  triageMessageAndScheduleNotification,
  validatePublicPollUrl,
} from './server/poller.ts';
import { getState, recordAiUsage, recordOfflineSyncAck, updateState } from './server/store.ts';

// Short-lived CSRF state store for GitHub OAuth popups
const oauthStates = new Map<string, number>();

function cleanExpiredOAuthStates() {
  const now = Date.now();
  for (const [key, expires] of oauthStates.entries()) {
    if (expires < now) oauthStates.delete(key);
  }
}

function isSafeHttpUrl(url: string): boolean {
  if (!url) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeAvatarSrc(src: string): boolean {
  if (!src) return true;
  if (src.startsWith('/src/assets/') || src.startsWith('/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(src)) {
    return src.length <= 2_500_000;
  }
  return isSafeHttpUrl(src);
}

function isSafeWorkspaceDataUrl(src: string): boolean {
  if (!src) return true;
  if (src.startsWith('/src/assets/') || src.startsWith('/assets/')) return true;
  if (
    /^data:(image\/(png|jpeg|jpg|webp|gif)|application\/pdf);base64,[a-zA-Z0-9+/=]+$/.test(src)
  ) {
    return src.length <= 12_000_000;
  }
  return false;
}

function detectLanguage(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    py: 'python',
    java: 'java',
    kt: 'kotlin',
    dart: 'dart',
    go: 'go',
    rs: 'rust',
    cpp: 'cpp',
    c: 'c',
    swift: 'swift',
    md: 'markdown',
    markdown: 'markdown',
    json: 'json',
    css: 'css',
    html: 'html',
    yml: 'yaml',
    yaml: 'yaml',
    sql: 'sql',
    sh: 'bash',
    pdf: 'pdf',
    png: 'image',
    jpg: 'image',
    jpeg: 'image',
    webp: 'image',
    gif: 'image',
    txt: 'plaintext',
  };
  return map[ext] || 'plaintext';
}

function resolveWorkspaceFileBuffer(node: WorkspaceNode): { buffer: Buffer; mimeType: string } | null {
  if (node.kind !== 'file') return null;

  if (node.dataUrl) {
    // 1. Base64 data URL
    const dataMatch = node.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (dataMatch) {
      return {
        mimeType: node.mimeType || dataMatch[1] || 'application/octet-stream',
        buffer: Buffer.from(dataMatch[2], 'base64'),
      };
    }

    // 2. Local safe asset file under src/assets or public/assets
    if (node.dataUrl.startsWith('/src/assets/') || node.dataUrl.startsWith('/assets/')) {
      const assetsRoot = node.dataUrl.startsWith('/src/assets/')
        ? path.resolve(process.cwd(), 'src', 'assets')
        : path.resolve(process.cwd(), 'public', 'assets');
      const rel = node.dataUrl.replace(/^\/(?:src\/)?assets\//, '');
      const resolved = path.resolve(assetsRoot, rel);
      if (resolved.startsWith(assetsRoot + path.sep) && fs.existsSync(resolved)) {
        return {
          mimeType: node.mimeType || 'application/octet-stream',
          buffer: fs.readFileSync(resolved),
        };
      }
    }
  }

  const text = node.content ?? '';
  return {
    mimeType: node.mimeType || 'text/plain; charset=utf-8',
    buffer: Buffer.from(text, 'utf-8'),
  };
}

function collectDescendantIds(nodes: WorkspaceNode[], rootIds: string[]): Set<string> {
  const toDelete = new Set<string>(rootIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of nodes) {
      if (node.parentId && toDelete.has(node.parentId) && !toDelete.has(node.id)) {
        toDelete.add(node.id);
        changed = true;
      }
    }
  }
  return toDelete;
}

function isDescendant(nodes: WorkspaceNode[], ancestorId: string, candidateId: string | null): boolean {
  let curr = candidateId;
  const visited = new Set<string>();
  while (curr) {
    if (curr === ancestorId) return true;
    if (visited.has(curr)) return true;
    visited.add(curr);
    curr = nodes.find((n) => n.id === curr)?.parentId ?? null;
  }
  return false;
}

function getAppBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw && raw !== 'MY_APP_URL' && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

async function startServer() {
  const app = express();
  const PORT = 3000;
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '25mb' }));

  // 0. Health probe & offline sync acknowledgement
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.post('/api/sync/ack', (req, res) => {
    const count = typeof req.body?.syncedCount === 'number' ? req.body.syncedCount : 1;
    const updated = recordOfflineSyncAck(count);
    res.json({ state: updated });
  });

  // 1. Hydrate full SAMAY OS state
  app.get('/api/state', (_req, res) => {
    res.json(getState());
  });

  // 2. Conversations & Streaming Chat
  app.post('/api/conversations', (req, res) => {
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 80)
        : 'New Conversation';
    const convId = `conv-${Date.now()}`;
    const now = new Date().toISOString();

    const updated = updateState((draft) => {
      draft.conversations.unshift({
        id: convId,
        title,
        projectId: draft.activeProjectId,
        updatedAt: now,
        messages: [],
      });
    });

    const created = updated.conversations.find((c) => c.id === convId);
    res.json({ conversation: created, state: updated });
  });

  app.delete('/api/conversations/:id', (req, res) => {
    const updated = updateState((draft) => {
      draft.conversations = draft.conversations.filter((c) => c.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  app.post('/api/chat/stream', async (req, res) => {
    const {
      conversationId,
      message,
      mood = 'adaptive',
      attachments = [],
      forceSearch = false,
    } = req.body as {
      conversationId: string;
      message: string;
      mood?: MoodMode;
      attachments?: AttachmentPayload[];
      forceSearch?: boolean;
    };

    if (!message || typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const state = getState();
      let conv = state.conversations.find((c) => c.id === conversationId);
      const now = new Date().toISOString();

      if (!conv) {
        const newId = conversationId || `conv-${Date.now()}`;
        updateState((draft) => {
          draft.conversations.unshift({
            id: newId,
            title: message.trim().slice(0, 48),
            projectId: draft.activeProjectId,
            updatedAt: now,
            messages: [],
          });
        });
        conv = getState().conversations.find((c) => c.id === newId)!;
      }

      const historyBefore = [...conv.messages];
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        content: message.trim(),
        createdAt: now,
        moodUsed: mood,
        attachments: attachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          previewDataUrl: a.mimeType.startsWith('image/')
            ? `data:${a.mimeType};base64,${a.dataBase64}`
            : undefined,
        })),
      };

      const latestState = getState();
      const activeProjectName = latestState.projects.find(
        (p) => p.id === latestState.activeProjectId
      )?.name;

      let toneSnapshot: ToneAdaptationSnapshot | null = latestState.toneProfile?.currentSnapshot ?? null;
      if (latestState.toneProfile?.autoAdapt || latestState.toneProfile?.lockedStyle) {
        const isManualLock = !latestState.toneProfile.autoAdapt && Boolean(latestState.toneProfile.lockedStyle);
        const lastToneAt = latestState.toneProfile.currentSnapshot?.updatedAt
          ? new Date(latestState.toneProfile.currentSnapshot.updatedAt).getTime()
          : 0;
        const wordCount = message.trim().split(/\s+/).filter(Boolean).length;
        // Avoid spending a second Gemini API request on rapid back-to-back or very short turns
        const shouldRefreshTone =
          isManualLock || (!lastToneAt && wordCount > 4) || (Date.now() - lastToneAt >= 45_000 && wordCount > 4);

        if (shouldRefreshTone) {
          try {
            toneSnapshot = await analyzeToneAndPersonality({
              message: message.trim(),
              recentTurns: historyBefore.slice(-4).map((m) => ({ role: m.role, content: m.content })),
              config: latestState.toneProfile,
              source: 'chat',
              activeProjectName,
            });
            sendEvent('tone', { snapshot: toneSnapshot });
          } catch {
            toneSnapshot = latestState.toneProfile.currentSnapshot ?? null;
          }
        }
      }

      const result = await streamSamayChat({
        state: latestState,
        history: historyBefore,
        message: message.trim(),
        mood: toneSnapshot?.mappedMood || mood,
        attachments,
        forceSearch,
        toneSnapshot,
        onChunk: (chunkText) => {
          sendEvent('chunk', { text: chunkText });
        },
      });

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now()}`,
        role: 'assistant',
        content: result.fullText,
        createdAt: new Date().toISOString(),
        moodUsed: toneSnapshot?.mappedMood || mood,
        routing: result.routing,
        citations: result.citations,
        activeSkillsUsed: result.activeSkillsUsed,
        toneAdaptation: toneSnapshot ?? undefined,
      };

      const updated = updateState((draft) => {
        const target = draft.conversations.find((c) => c.id === conv!.id);
        if (target) {
          if (target.messages.length === 0 || target.title === 'New Conversation') {
            target.title = message.trim().slice(0, 52);
          }
          target.messages.push(userMsg, assistantMsg);
          target.updatedAt = assistantMsg.createdAt;
        }
        if (toneSnapshot) {
          draft.toneProfile.currentSnapshot = toneSnapshot;
          draft.toneProfile.history = [toneSnapshot, ...(draft.toneProfile.history || [])].slice(
            0,
            12
          );
        }
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: assistantMsg.createdAt,
          actor: 'SAMAY Brain',
          action: `Routed chat to ${result.routing.model} (${result.routing.category})`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: toneSnapshot
            ? `${result.routing.reason} · Tone: ${toneSnapshot.recommendedStyle} (${toneSnapshot.emotionalState})`
            : result.routing.reason,
        });
        draft.auditLogs = draft.auditLogs.slice(0, 60);
      });

      sendEvent('done', {
        conversationId: conv.id,
        assistantMessage: assistantMsg,
        retrievedMemories: result.retrievedMemories,
        toneSnapshot,
        state: updated,
      });
      res.end();
    } catch (err) {
      const errMsg = formatGeminiApiError(err, 'Unexpected Gemini API error.');
      sendEvent('error', { error: errMsg });
      res.end();
    }
  });

  // 3. Workspace Folders, Subfolders & Files CRUD + Upload + Bulk Operations
  app.post('/api/files', (req, res) => {
    const {
      parentId = null,
      name,
      kind = 'file',
      content = '',
      mimeType,
      dataUrl,
      sizeBytes,
    } = req.body as {
      parentId?: string | null;
      name: string;
      kind?: 'folder' | 'file';
      content?: string;
      mimeType?: string;
      dataUrl?: string;
      sizeBytes?: number;
    };

    const cleanName = typeof name === 'string' ? name.trim().replace(/[\\/]+/g, '') : '';
    if (!cleanName || cleanName === '.' || cleanName === '..' || cleanName.length > 120) {
      res.status(400).json({ error: 'Please provide a valid file or folder name.' });
      return;
    }

    if (typeof dataUrl === 'string' && dataUrl && !isSafeWorkspaceDataUrl(dataUrl)) {
      res.status(400).json({
        error: 'Unsupported or oversized binary file. Supported binary uploads: PNG, JPG, WEBP, GIF, and PDF (up to 8 MB).',
      });
      return;
    }

    const current = getState();
    if (parentId !== null) {
      const parent = current.files.find((f) => f.id === parentId && f.kind === 'folder');
      if (!parent) {
        res.status(400).json({ error: 'Target parent folder does not exist.' });
        return;
      }
    }

    const duplicate = current.files.find(
      (f) => f.parentId === parentId && f.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      res.status(409).json({ error: `An item named "${cleanName}" already exists in this folder.` });
      return;
    }

    const safeContent =
      kind === 'file' && !dataUrl ? String(content ?? '').slice(0, 500_000) : undefined;
    const safeDataUrl = kind === 'file' && typeof dataUrl === 'string' && dataUrl ? dataUrl : undefined;
    const computedBytes =
      typeof sizeBytes === 'number' && sizeBytes >= 0
        ? Math.round(sizeBytes)
        : safeContent
        ? Buffer.byteLength(safeContent, 'utf-8')
        : safeDataUrl
        ? Math.round((safeDataUrl.length * 3) / 4)
        : 0;

    const now = new Date().toISOString();
    const newId = `${kind === 'folder' ? 'fld' : 'file'}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

    const updated = updateState((draft) => {
      draft.files.push({
        id: newId,
        parentId,
        name: cleanName,
        kind: kind === 'folder' ? 'folder' : 'file',
        content: safeContent,
        language: kind === 'file' ? detectLanguage(cleanName) : undefined,
        mimeType:
          kind === 'file' && typeof mimeType === 'string' && mimeType.trim()
            ? mimeType.trim().slice(0, 100)
            : undefined,
        dataUrl: safeDataUrl,
        updatedAt: now,
        sizeBytes: computedBytes,
      });
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'Workspace Explorer',
        action: `${safeDataUrl ? 'Uploaded' : 'Created'} ${kind} "${cleanName}"`,
        riskLevel: 'low',
        outcome: 'completed',
        detail: parentId ? `Inside folder ${parentId}` : 'At workspace root',
      });
    });

    const node = updated.files.find((f) => f.id === newId);
    res.json({ node, state: updated });
  });

  app.patch('/api/files/:id', (req, res) => {
    const { name, content, parentId } = req.body as {
      name?: string;
      content?: string;
      parentId?: string | null;
    };
    const current = getState();
    const target = current.files.find((f) => f.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'File or folder not found.' });
      return;
    }

    if (parentId !== undefined && parentId !== target.parentId) {
      if (parentId !== null) {
        const dest = current.files.find((f) => f.id === parentId && f.kind === 'folder');
        if (!dest) {
          res.status(400).json({ error: 'Destination folder not found.' });
          return;
        }
        if (target.kind === 'folder' && isDescendant(current.files, target.id, parentId)) {
          res.status(400).json({ error: 'Cannot move a folder inside itself or one of its subfolders.' });
          return;
        }
      }
    }

    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      const node = draft.files.find((f) => f.id === req.params.id);
      if (!node) return;
      if (typeof name === 'string') {
        const clean = name.trim().replace(/[\\/]+/g, '');
        if (clean && clean !== '.' && clean !== '..' && clean.length <= 120) {
          node.name = clean;
          if (node.kind === 'file') node.language = detectLanguage(clean);
        }
      }
      if (node.kind === 'file' && typeof content === 'string') {
        const clipped = content.slice(0, 500_000);
        node.content = clipped;
        node.sizeBytes = Buffer.byteLength(clipped, 'utf-8');
      }
      if (parentId !== undefined) {
        node.parentId = parentId;
      }
      node.updatedAt = now;
    });

    res.json({ state: updated });
  });

  app.post('/api/files/bulk-delete', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    if (ids.length === 0) {
      res.status(400).json({ error: 'Select at least one item to delete.' });
      return;
    }

    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      const toDelete = collectDescendantIds(draft.files, ids);
      draft.files = draft.files.filter((f) => !toDelete.has(f.id));
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'Workspace Explorer',
        action: `Deleted ${toDelete.size} item(s)`,
        riskLevel: 'medium',
        outcome: 'completed',
        detail: `Removed ${ids.length} selected entry(s) and nested children.`,
      });
    });

    res.json({ state: updated });
  });

  app.post('/api/files/bulk-move', (req, res) => {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.filter((x: unknown): x is string => typeof x === 'string')
      : [];
    const targetParentId: string | null =
      typeof req.body?.targetParentId === 'string' ? req.body.targetParentId : null;

    if (ids.length === 0) {
      res.status(400).json({ error: 'Select at least one item to move.' });
      return;
    }

    const current = getState();
    if (targetParentId !== null) {
      const dest = current.files.find((f) => f.id === targetParentId && f.kind === 'folder');
      if (!dest) {
        res.status(400).json({ error: 'Destination folder does not exist.' });
        return;
      }
    }

    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      for (const id of ids) {
        const node = draft.files.find((f) => f.id === id);
        if (!node) continue;
        if (node.kind === 'folder' && isDescendant(draft.files, node.id, targetParentId)) {
          continue;
        }
        node.parentId = targetParentId;
        node.updatedAt = now;
      }
    });

    res.json({ state: updated });
  });

  // 3b. Standard HTTP Range Resumable File Download (supports 206 Partial Content pause/resume)
  app.get('/api/files/:id/download', (req, res) => {
    const state = getState();
    let buffer: Buffer;
    let mimeType = 'application/octet-stream';
    let filename = 'samay-download.bin';

    if (req.params.id === 'workspace-bundle') {
      // Export full SAMAY workspace snapshot padded cleanly to a downloadable bundle
      const payload = JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          app: 'SAMAY Personal AI OS',
          version: state.updateState.appVersion,
          projects: state.projects,
          files: state.files.map((f) => ({
            id: f.id,
            parentId: f.parentId,
            name: f.name,
            kind: f.kind,
            language: f.language,
            sizeBytes: f.sizeBytes,
            content: f.content,
          })),
          memories: state.memories,
          skills: state.skills,
          websiteItems: state.websiteItems,
          // Include deterministic formatted snapshot section (~1.2 MB) so multi-chunk Range pause/resume is visibly smooth
          offlineCacheIndex: Array.from({ length: 1800 }, (_, i) => ({
            block: i + 1,
            checksum: crypto.createHash('sha256').update(`samay-block-${i}`).digest('hex'),
            filesCount: state.files.length,
          })),
        },
        null,
        2
      );
      buffer = Buffer.from(payload, 'utf-8');
      mimeType = 'application/json; charset=utf-8';
      filename = 'samay-workspace-bundle.json';
    } else {
      const node = state.files.find((f) => f.id === req.params.id && f.kind === 'file');
      if (!node) {
        res.status(404).json({ error: 'Workspace file not found.' });
        return;
      }
      const resolved = resolveWorkspaceFileBuffer(node);
      if (!resolved) {
        res.status(404).json({ error: 'File contents could not be read.' });
        return;
      }
      buffer = resolved.buffer;
      mimeType = resolved.mimeType;
      filename = node.name.replace(/["\\\r\n]/g, '_');
    }

    const totalLength = buffer.length;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Total-Bytes', String(totalLength));

    const rangeHeader = req.headers.range;
    if (!rangeHeader) {
      res.setHeader('Content-Length', String(totalLength));
      res.status(200).send(buffer);
      return;
    }

    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalLength}`);
      res.status(416).json({ error: 'Invalid Range header format.' });
      return;
    }

    const rawStart = match[1];
    const rawEnd = match[2];
    let start = rawStart ? parseInt(rawStart, 10) : 0;
    let end = rawEnd ? parseInt(rawEnd, 10) : totalLength - 1;

    if (!rawStart && rawEnd) {
      // Suffix byte range: bytes=-500
      const suffix = parseInt(rawEnd, 10);
      start = Math.max(0, totalLength - suffix);
      end = totalLength - 1;
    }

    if (totalLength === 0) {
      res.setHeader('Content-Length', '0');
      res.status(200).send(Buffer.alloc(0));
      return;
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= totalLength || start > end) {
      res.setHeader('Content-Range', `bytes */${totalLength}`);
      res.status(416).json({ error: 'Requested byte range is not satisfiable.' });
      return;
    }

    end = Math.min(end, totalLength - 1);
    const chunk = buffer.subarray(start, end + 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
    res.setHeader('Content-Length', String(chunk.length));
    res.send(chunk);
  });

  // 4. GitHub OAuth 2.0 Popup Flow (following AI Studio iframe OAuth guidelines)
  app.get('/api/auth/github/url', (_req, res) => {
    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    const redirectUri = `${getAppBaseUrl()}/auth/github/callback`;

    if (!clientId || !clientSecret) {
      res.json({
        configured: false,
        redirectUri,
        message:
          'Configure GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Settings > Secrets to enable GitHub OAuth sign-in.',
      });
      return;
    }

    cleanExpiredOAuthStates();
    const stateToken = crypto.randomBytes(24).toString('hex');
    oauthStates.set(stateToken, Date.now() + 10 * 60 * 1000);

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: 'read:user user:email',
      state: stateToken,
    });

    res.json({
      configured: true,
      redirectUri,
      url: `https://github.com/login/oauth/authorize?${params.toString()}`,
    });
  });

  const handleGitHubCallback = async (req: express.Request, res: express.Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const stateParam = typeof req.query.state === 'string' ? req.query.state : '';

    const renderPopupResult = (ok: boolean, message: string) => {
      const safePayload = JSON.stringify({
        type: ok ? 'GITHUB_OAUTH_SUCCESS' : 'GITHUB_OAUTH_ERROR',
        message,
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
  <body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#071913;color:#f4f5f7;margin:0;padding:24px;text-align:center;">
    <div>
      <p style="font-size:15px;margin:0 0 8px;">${ok ? 'GitHub connected to SAMAY.' : 'GitHub sign-in could not be completed.'}</p>
      <p style="font-size:13px;opacity:0.75;margin:0;">This window will close automatically.</p>
    </div>
    <script>
      if (window.opener) {
        window.opener.postMessage(${safePayload}, '*');
        setTimeout(() => window.close(), 350);
      } else {
        window.location.href = '/';
      }
    </script>
  </body>
</html>`);
    };

    cleanExpiredOAuthStates();
    if (!code || !stateParam || !oauthStates.has(stateParam)) {
      renderPopupResult(false, 'Invalid or expired OAuth state token.');
      return;
    }
    oauthStates.delete(stateParam);

    const clientId = process.env.GITHUB_CLIENT_ID?.trim();
    const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      renderPopupResult(false, 'GitHub OAuth credentials are not configured on the server.');
      return;
    }

    try {
      const redirectUri = `${getAppBaseUrl()}/auth/github/callback`;
      const tokenResp = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      });
      const tokenData = (await tokenResp.json()) as { access_token?: string; error_description?: string };
      if (!tokenData.access_token) {
        renderPopupResult(false, tokenData.error_description || 'Token exchange failed.');
        return;
      }

      const userResp = await fetch('https://api.github.com/user', {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'SAMAY-Personal-AI-OS',
        },
      });
      if (!userResp.ok) {
        renderPopupResult(false, 'Unable to fetch GitHub user profile.');
        return;
      }
      const ghUser = (await userResp.json()) as {
        login: string;
        name?: string;
        avatar_url?: string;
        html_url: string;
        bio?: string;
        public_repos?: number;
        followers?: number;
        email?: string;
        location?: string;
        blog?: string;
      };

      const now = new Date().toISOString();
      updateState((draft) => {
        draft.githubAccount = {
          connected: true,
          login: ghUser.login,
          name: ghUser.name || ghUser.login,
          avatarUrl: ghUser.avatar_url || draft.settings.userProfile.avatarUrl,
          profileUrl: ghUser.html_url,
          bio: ghUser.bio || '',
          publicRepos: ghUser.public_repos ?? 0,
          followers: ghUser.followers ?? 0,
          email: ghUser.email || undefined,
          connectedAt: now,
        };
        if (ghUser.name) draft.settings.userProfile.name = ghUser.name;
        if (ghUser.avatar_url) draft.settings.userProfile.avatarUrl = ghUser.avatar_url;
        if (ghUser.email) draft.settings.userProfile.email = ghUser.email;
        if (ghUser.location) draft.settings.userProfile.location = ghUser.location;
        draft.settings.userProfile.handle = ghUser.login;

        const ghSocial = draft.socials.find((s) => s.platform === 'github');
        if (ghSocial) {
          ghSocial.handle = `@${ghUser.login}`;
          ghSocial.url = ghUser.html_url;
          ghSocial.connected = true;
          ghSocial.verifiedViaOAuth = true;
          ghSocial.connectedAt = now;
        }

        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: now,
          actor: 'GitHub OAuth',
          action: `Signed in as @${ghUser.login}`,
          riskLevel: 'low',
          outcome: 'approved',
          detail: 'Authenticated via GitHub OAuth 2.0 popup flow.',
        });
      });

      // Set iframe-compatible HttpOnly cookie marker (token itself never leaves server memory)
      const sessionId = crypto.randomBytes(24).toString('hex');
      res.setHeader(
        'Set-Cookie',
        `samay_gh_session=${sessionId}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=604800`
      );
      renderPopupResult(true, `Signed in as @${ghUser.login}`);
    } catch (err) {
      renderPopupResult(
        false,
        err instanceof Error ? err.message : 'Unexpected OAuth error.'
      );
    }
  };

  app.get(['/auth/github/callback', '/auth/github/callback/'], handleGitHubCallback);

  app.post('/api/auth/github/logout', (_req, res) => {
    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      const prevLogin = draft.githubAccount?.login;
      draft.githubAccount = null;
      const ghSocial = draft.socials.find((s) => s.platform === 'github');
      if (ghSocial && ghSocial.verifiedViaOAuth) {
        ghSocial.connected = false;
        ghSocial.verifiedViaOAuth = false;
      }
      if (prevLogin) {
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: now,
          actor: 'GitHub OAuth',
          action: `Signed out @${prevLogin}`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: 'Cleared GitHub session.',
        });
      }
    });
    res.setHeader(
      'Set-Cookie',
      'samay_gh_session=; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
    );
    res.json({ state: updated });
  });

  // 5. User Profile & Social Media Connect API
  app.patch('/api/profile', (req, res) => {
    const patch = req.body as Partial<UserProfile>;
    if (patch.website && !isSafeHttpUrl(patch.website)) {
      res.status(400).json({ error: 'Website URL must start with http:// or https://.' });
      return;
    }
    if (patch.avatarUrl && !isSafeAvatarSrc(patch.avatarUrl)) {
      res.status(400).json({ error: 'Invalid avatar image format or URL.' });
      return;
    }

    const updated = updateState((draft) => {
      const p = draft.settings.userProfile;
      if (typeof patch.name === 'string' && patch.name.trim()) p.name = patch.name.trim().slice(0, 80);
      if (typeof patch.handle === 'string') p.handle = patch.handle.trim().replace(/^@/, '').slice(0, 48);
      if (typeof patch.email === 'string') p.email = patch.email.trim().slice(0, 120);
      if (typeof patch.role === 'string') p.role = patch.role.trim().slice(0, 80);
      if (typeof patch.bio === 'string') p.bio = patch.bio.trim().slice(0, 320);
      if (typeof patch.location === 'string') p.location = patch.location.trim().slice(0, 80);
      if (typeof patch.website === 'string') p.website = patch.website.trim().slice(0, 200);
      if (typeof patch.avatarUrl === 'string' && patch.avatarUrl.trim()) p.avatarUrl = patch.avatarUrl.trim();
      if (typeof patch.workingStyle === 'string') p.workingStyle = patch.workingStyle.trim().slice(0, 300);
    });
    res.json({ state: updated });
  });

  app.patch('/api/socials/:id', (req, res) => {
    const { handle, url, connected } = req.body as {
      handle?: string;
      url?: string;
      connected?: boolean;
    };

    const cleanUrl = typeof url === 'string' ? url.trim() : undefined;
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      res.status(400).json({ error: 'Social profile URL must start with https:// or http://.' });
      return;
    }

    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      const soc = draft.socials.find((s) => s.id === req.params.id);
      if (!soc) return;
      if (typeof handle === 'string') soc.handle = handle.trim().slice(0, 80);
      if (cleanUrl !== undefined) soc.url = cleanUrl.slice(0, 260);
      if (typeof connected === 'boolean') {
        soc.connected = connected;
        soc.connectedAt = connected ? now : undefined;
      }
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'Profile Hub',
        action: `${soc.connected ? 'Connected' : 'Updated'} ${soc.label}`,
        riskLevel: 'low',
        outcome: 'completed',
        detail: soc.handle || soc.url || soc.label,
      });
    });

    res.json({ state: updated });
  });

  // 5b. Direct Personal Website Projects & Content Publisher
  app.patch('/api/website/config', (req, res) => {
    const patch = req.body as Partial<WebsiteConfig>;
    const validAccents = ['sapphire', 'emerald', 'violet', 'amber'];
    const updated = updateState((draft) => {
      if (typeof patch.siteTitle === 'string' && patch.siteTitle.trim()) {
        draft.websiteConfig.siteTitle = patch.siteTitle.trim().slice(0, 100);
      }
      if (typeof patch.tagline === 'string') {
        draft.websiteConfig.tagline = patch.tagline.trim().slice(0, 140);
      }
      if (typeof patch.heroIntro === 'string') {
        draft.websiteConfig.heroIntro = patch.heroIntro.trim().slice(0, 420);
      }
      if (typeof patch.accentColor === 'string' && validAccents.includes(patch.accentColor)) {
        draft.websiteConfig.accentColor = patch.accentColor as WebsiteConfig['accentColor'];
      }
      if (typeof patch.showSocials === 'boolean') {
        draft.websiteConfig.showSocials = patch.showSocials;
      }
      if (typeof patch.showContactEmail === 'boolean') {
        draft.websiteConfig.showContactEmail = patch.showContactEmail;
      }
    });
    res.json({ state: updated });
  });

  app.post('/api/website/items', (req, res) => {
    const body = req.body as Partial<WebsiteContentItem>;
    const cleanTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
    if (!cleanTitle) {
      res.status(400).json({ error: 'A title is required to publish content to your website.' });
      return;
    }

    if (body.liveUrl && !isSafeHttpUrl(body.liveUrl)) {
      res.status(400).json({ error: 'Live URL must start with https:// or http://.' });
      return;
    }
    if (body.repoUrl && !isSafeHttpUrl(body.repoUrl)) {
      res.status(400).json({ error: 'Repository URL must start with https:// or http://.' });
      return;
    }
    if (body.coverImageUrl && !isSafeAvatarSrc(body.coverImageUrl)) {
      res.status(400).json({ error: 'Cover image must be a valid image upload or https:// URL.' });
      return;
    }
    if (body.fileDataUrl && !isSafeWorkspaceDataUrl(body.fileDataUrl)) {
      res.status(400).json({ error: 'Attached file payload is not a supported safe image or PDF.' });
      return;
    }

    const validKinds: WebsiteItemKind[] = ['project', 'article', 'media', 'document', 'code'];
    const kind: WebsiteItemKind =
      body.kind && validKinds.includes(body.kind) ? body.kind : 'project';

    const cleanTags = Array.isArray(body.tags)
      ? body.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 32))
          .slice(0, 8)
      : [];

    const now = new Date().toISOString();
    const newId = `web-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

    const item: WebsiteContentItem = {
      id: newId,
      title: cleanTitle,
      kind,
      summary: typeof body.summary === 'string' ? body.summary.trim().slice(0, 360) : '',
      body: typeof body.body === 'string' ? body.body.slice(0, 120_000) : undefined,
      coverImageUrl: body.coverImageUrl?.trim() || undefined,
      liveUrl: body.liveUrl?.trim() || undefined,
      repoUrl: body.repoUrl?.trim() || undefined,
      sourceFileId: typeof body.sourceFileId === 'string' ? body.sourceFileId : null,
      fileMimeType: typeof body.fileMimeType === 'string' ? body.fileMimeType.slice(0, 80) : undefined,
      fileDataUrl: body.fileDataUrl || undefined,
      tags: cleanTags,
      featured: Boolean(body.featured),
      published: body.published !== false,
      createdAt: now,
      updatedAt: now,
    };

    const updated = updateState((draft) => {
      draft.websiteItems.unshift(item);
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'Website Publisher',
        action: `Added ${kind} "${cleanTitle}" to personal website`,
        riskLevel: 'low',
        outcome: 'completed',
        detail: item.published ? 'Published live' : 'Saved as draft',
      });
    });

    res.json({ item, state: updated });
  });

  app.patch('/api/website/items/:id', (req, res) => {
    const patch = req.body as Partial<WebsiteContentItem>;
    if (patch.liveUrl && !isSafeHttpUrl(patch.liveUrl)) {
      res.status(400).json({ error: 'Live URL must start with https:// or http://.' });
      return;
    }
    if (patch.repoUrl && !isSafeHttpUrl(patch.repoUrl)) {
      res.status(400).json({ error: 'Repository URL must start with https:// or http://.' });
      return;
    }
    if (patch.coverImageUrl && !isSafeAvatarSrc(patch.coverImageUrl)) {
      res.status(400).json({ error: 'Cover image must be a valid image upload or https:// URL.' });
      return;
    }

    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      const target = draft.websiteItems.find((i) => i.id === req.params.id);
      if (!target) return;
      if (typeof patch.title === 'string' && patch.title.trim()) {
        target.title = patch.title.trim().slice(0, 120);
      }
      if (typeof patch.summary === 'string') target.summary = patch.summary.trim().slice(0, 360);
      if (typeof patch.body === 'string') target.body = patch.body.slice(0, 120_000);
      if (typeof patch.liveUrl === 'string') target.liveUrl = patch.liveUrl.trim() || undefined;
      if (typeof patch.repoUrl === 'string') target.repoUrl = patch.repoUrl.trim() || undefined;
      if (typeof patch.coverImageUrl === 'string') {
        target.coverImageUrl = patch.coverImageUrl.trim() || undefined;
      }
      if (Array.isArray(patch.tags)) {
        target.tags = patch.tags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 32))
          .slice(0, 8);
      }
      if (typeof patch.featured === 'boolean') target.featured = patch.featured;
      if (typeof patch.published === 'boolean') target.published = patch.published;
      target.updatedAt = now;
    });
    res.json({ state: updated });
  });

  app.delete('/api/website/items/:id', (req, res) => {
    const updated = updateState((draft) => {
      draft.websiteItems = draft.websiteItems.filter((i) => i.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  // Public read-only JSON feed so users can embed their SAMAY website projects/content on any external site
  app.get('/api/public/website-feed', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const s = getState();
    res.json({
      site: s.websiteConfig,
      author: {
        name: s.settings.userProfile.name,
        handle: s.settings.userProfile.handle,
        role: s.settings.userProfile.role,
        bio: s.settings.userProfile.bio,
        location: s.settings.userProfile.location,
        website: s.settings.userProfile.website,
        email: s.websiteConfig.showContactEmail ? s.settings.userProfile.email : undefined,
      },
      socials: s.websiteConfig.showSocials
        ? s.socials
            .filter((soc) => soc.connected && soc.url)
            .map((soc) => ({ platform: soc.platform, label: soc.label, handle: soc.handle, url: soc.url }))
        : [],
      items: s.websiteItems
        .filter((i) => i.published)
        .map(({ id, title, kind, summary, body, liveUrl, repoUrl, tags, featured, updatedAt }) => ({
          id,
          title,
          kind,
          summary,
          body,
          liveUrl,
          repoUrl,
          tags,
          featured,
          updatedAt,
        })),
    });
  });

  // 6. Multi-Agent Harness Orchestration
  app.post('/api/orchestrate', async (req, res) => {
    try {
      const { objective, selectedAgentIds = [] } = req.body as {
        objective: string;
        selectedAgentIds?: string[];
      };
      if (!objective || !objective.trim()) {
        res.status(400).json({ error: 'An orchestration objective is required.' });
        return;
      }

      const run = await runHarnessOrchestration({
        state: getState(),
        objective: objective.trim(),
        selectedAgentIds,
      });

      const updated = updateState((draft) => {
        draft.harnessRuns.unshift(run);
        draft.harnessRuns = draft.harnessRuns.slice(0, 20);
        draft.memories.unshift({
          id: `mem-${Date.now()}`,
          layer: 'episodic',
          title: `Agent Run: ${objective.trim().slice(0, 46)}`,
          content:
            run.verificationSummary ||
            `Multi-agent harness run executed with ${run.selectedAgents.length} specialists.`,
          source: 'SAMAY Harness',
          confidence: run.verificationPassed ? 0.94 : 0.72,
          projectId: draft.activeProjectId,
          updatedAt: run.completedAt || run.createdAt,
          pinned: false,
        });
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actor: 'SAMAY Orchestrator',
          action: `Multi-agent harness run (${run.selectedAgents.length} specialists)`,
          riskLevel: 'low',
          outcome: run.verificationPassed ? 'completed' : 'error',
          detail: objective.trim().slice(0, 120),
        });
      });

      res.json({ run, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Orchestration failed.'),
      });
    }
  });

  // 7. Dedicated Grounded Research Engine
  app.post('/api/research', async (req, res) => {
    try {
      const { question, scope = '', citationStyle = 'APA 7', urls = [] } = req.body as {
        question: string;
        scope?: string;
        citationStyle?: 'APA 7' | 'IEEE' | 'Markdown';
        urls?: string[];
      };

      if (!question || !question.trim()) {
        res.status(400).json({ error: 'A research question is required.' });
        return;
      }

      const report = await runGroundedResearch({
        question: question.trim(),
        scope: scope.trim(),
        citationStyle,
        urls: Array.isArray(urls) ? urls : [],
      });

      const updated = updateState((draft) => {
        draft.researchReports.unshift(report);
        draft.researchReports = draft.researchReports.slice(0, 25);
        draft.memories.unshift({
          id: `mem-${Date.now()}`,
          layer: 'project',
          title: `Research: ${question.trim().slice(0, 48)}`,
          content: report.executiveSummary.slice(0, 260),
          source: `Research Workbench (${report.citations.length} live sources)`,
          confidence: report.citations.length > 0 ? 0.96 : 0.8,
          projectId: draft.activeProjectId,
          updatedAt: report.createdAt,
          pinned: false,
        });
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: report.createdAt,
          actor: 'Research Agent',
          action: `Grounded web synthesis (${report.citations.length} citations)`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: question.trim().slice(0, 110),
        });
      });

      res.json({ report, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Research synthesis failed.'),
      });
    }
  });

  // 8. Voice STT & TTS
  app.post('/api/voice/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm', language = 'English' } = req.body as {
        audioBase64: string;
        mimeType?: string;
        language?: string;
      };
      if (!audioBase64) {
        res.status(400).json({ error: 'Audio payload is required.' });
        return;
      }
      const transcript = await transcribeVoiceAudio(audioBase64, mimeType, language);
      res.json({ transcript });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Audio transcription failed.'),
      });
    }
  });

  app.post('/api/voice/speak', async (req, res) => {
    try {
      const { text, voiceName = 'Kore', mood = 'adaptive' } = req.body as {
        text: string;
        voiceName?: VoiceName;
        mood?: MoodMode;
      };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }
      const audioBase64 = await synthesizeVoiceSpeech({
        text: text.trim(),
        voiceName,
        mood,
      });
      res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Speech synthesis failed.'),
      });
    }
  });

  // 9. Memory CRUD
  app.post('/api/memories', (req, res) => {
    const body = req.body as Partial<MemoryItem>;
    if (!body.title?.trim() || !body.content?.trim()) {
      res.status(400).json({ error: 'Memory title and content are required.' });
      return;
    }
    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      draft.memories.unshift({
        id: `mem-${Date.now()}`,
        layer: body.layer || 'semantic',
        title: body.title!.trim(),
        content: body.content!.trim(),
        source: body.source?.trim() || 'User Entry',
        confidence: typeof body.confidence === 'number' ? body.confidence : 0.95,
        projectId: body.projectId !== undefined ? body.projectId : draft.activeProjectId,
        updatedAt: now,
        pinned: Boolean(body.pinned),
      });
    });
    res.json({ state: updated });
  });

  app.patch('/api/memories/:id', (req, res) => {
    const updated = updateState((draft) => {
      const target = draft.memories.find((m) => m.id === req.params.id);
      if (target) {
        if (typeof req.body.pinned === 'boolean') target.pinned = req.body.pinned;
        if (typeof req.body.title === 'string') target.title = req.body.title.trim();
        if (typeof req.body.content === 'string') target.content = req.body.content.trim();
        if (typeof req.body.layer === 'string') target.layer = req.body.layer;
        target.updatedAt = new Date().toISOString();
      }
    });
    res.json({ state: updated });
  });

  app.delete('/api/memories/:id', (req, res) => {
    const updated = updateState((draft) => {
      draft.memories = draft.memories.filter((m) => m.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  // 10. Skills CRUD & Toggle
  app.post('/api/skills', (req, res) => {
    const body = req.body as Partial<SkillItem>;
    if (!body.name?.trim() || !body.instructions?.trim()) {
      res.status(400).json({ error: 'Skill name and instructions are required.' });
      return;
    }
    const slug = (body.slug || body.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const updated = updateState((draft) => {
      draft.skills.unshift({
        id: `skill-${Date.now()}`,
        slug,
        name: body.name!.trim(),
        category: body.category || 'engineering',
        description: body.description?.trim() || 'Custom portable Agent Skill',
        activationCriteria:
          body.activationCriteria?.trim() || 'Active in matching conversations and agent workflows.',
        instructions: body.instructions!.trim(),
        safetyConstraints: body.safetyConstraints?.trim() || 'Respect SAMAY permission boundaries.',
        version: '1.0.0',
        license: 'MIT',
        enabled: true,
      });
    });
    res.json({ state: updated });
  });

  app.patch('/api/skills/:id', (req, res) => {
    const updated = updateState((draft) => {
      const skill = draft.skills.find((s) => s.id === req.params.id);
      if (skill && typeof req.body.enabled === 'boolean') {
        skill.enabled = req.body.enabled;
      }
    });
    res.json({ state: updated });
  });

  // 11. MCP Hub Controls
  app.post('/api/mcp', (req, res) => {
    const {
      name,
      endpoint,
      transport = 'streamable-http',
      scope = 'remote',
      description = '',
    } = req.body as {
      name: string;
      endpoint: string;
      transport?: 'stdio' | 'sse' | 'streamable-http';
      scope?: 'local' | 'remote';
      description?: string;
    };
    if (!name?.trim() || !endpoint?.trim()) {
      res.status(400).json({ error: 'MCP server name and endpoint are required.' });
      return;
    }
    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      draft.mcpServers.unshift({
        id: `mcp-${Date.now()}`,
        name: name.trim(),
        endpoint: endpoint.trim(),
        transport,
        scope,
        status: 'requires_approval',
        riskLevel: 'medium',
        description:
          description.trim() ||
          'User-configured MCP tool server (untrusted by default until approved).',
        tools: [
          {
            name: 'inspect_capabilities',
            risk: 'low',
            allowed: true,
            description: 'Read server tool schema',
          },
        ],
        lastCheckedAt: now,
      });
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'MCP Hub',
        action: `Registered MCP server "${name.trim()}"`,
        riskLevel: 'medium',
        outcome: 'allowed',
        detail: `Defaulted to requires_approval for untrusted endpoint ${endpoint.trim()}`,
      });
    });
    res.json({ state: updated });
  });

  app.patch('/api/mcp/:id', (req, res) => {
    const updated = updateState((draft) => {
      const srv = draft.mcpServers.find((m) => m.id === req.params.id);
      if (!srv) return;
      if (typeof req.body.status === 'string') {
        srv.status = req.body.status;
        srv.lastCheckedAt = new Date().toISOString();
      }
      if (typeof req.body.toolName === 'string' && typeof req.body.allowed === 'boolean') {
        const tool = srv.tools.find((t) => t.name === req.body.toolName);
        if (tool) tool.allowed = req.body.allowed;
      }
    });
    res.json({ state: updated });
  });

  // 12. Automation Jobs & Live Execution
  app.post('/api/automations/:id/run', async (req, res) => {
    const state = getState();
    const job = state.automations.find((j) => j.id === req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Automation job not found.' });
      return;
    }
    try {
      const result = await executeAutomationJob(job.prompt, state);
      const now = new Date().toISOString();
      const updated = updateState((draft) => {
        const target = draft.automations.find((j) => j.id === req.params.id);
        if (target) {
          target.lastRunAt = now;
          target.lastStatus = 'completed';
          target.lastOutput = result.output;
          target.citations = result.citations;
        }
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: now,
          actor: 'Automation Engine',
          action: `Executed workflow "${job.name}"`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: `Completed with ${result.citations.length} grounded references.`,
        });
      });
      res.json({ state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Automation execution failed.'),
      });
    }
  });

  app.post('/api/automations', (req, res) => {
    const body = req.body as {
      name?: string;
      schedule?: string;
      intervalMinutes?: number;
      prompt?: string;
      agentId?: string;
    };
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 140) : '';
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
    if (!name || !prompt) {
      res.status(400).json({ error: 'Workflow name and prompt are required.' });
      return;
    }
    const intervalMinutes =
      typeof body.intervalMinutes === 'number' && Number.isFinite(body.intervalMinutes)
        ? Math.max(5, Math.min(1440, Math.round(body.intervalMinutes)))
        : 60;
    const schedule =
      typeof body.schedule === 'string' && body.schedule.trim()
        ? body.schedule.trim().slice(0, 80)
        : intervalMinutes >= 60
        ? `Every ${Math.round(intervalMinutes / 60)}h`
        : `Every ${intervalMinutes}m`;

    const now = new Date().toISOString();
    const job = {
      id: `auto-${Date.now()}`,
      name,
      schedule,
      intervalMinutes,
      triggerType: 'schedule' as const,
      agentId: typeof body.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : 'agent-research',
      prompt,
      enabled: true,
      lastStatus: 'idle' as const,
    };

    const updated = updateState((draft) => {
      draft.automations.unshift(job);
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'Human Operator',
        action: `Created scheduled workflow "${job.name}"`,
        riskLevel: 'low',
        outcome: 'completed',
        detail: `Schedule: ${job.schedule} (${intervalMinutes}m interval).`,
      });
    });
    res.json({ job, state: updated });
  });

  app.patch('/api/automations/:id', (req, res) => {
    const updated = updateState((draft) => {
      const job = draft.automations.find((j) => j.id === req.params.id);
      if (job) {
        if (typeof req.body.enabled === 'boolean') {
          job.enabled = req.body.enabled;
        }
        if (typeof req.body.intervalMinutes === 'number' && Number.isFinite(req.body.intervalMinutes)) {
          job.intervalMinutes = Math.max(5, Math.min(1440, Math.round(req.body.intervalMinutes)));
        }
      }
    });
    res.json({ state: updated });
  });

  app.delete('/api/automations/:id', (req, res) => {
    const updated = updateState((draft) => {
      const existing = draft.automations.find((j) => j.id === req.params.id);
      draft.automations = draft.automations.filter((j) => j.id !== req.params.id);
      if (existing) {
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actor: 'Human Operator',
          action: `Deleted workflow "${existing.name}"`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: 'Removed custom automation workflow.',
        });
      }
    });
    res.json({ state: updated });
  });

  // 13. Human Approval Gate, Projects & Settings
  app.post('/api/approvals/:id/decide', (req, res) => {
    const decision = req.body?.decision === 'approved' ? 'approved' : 'denied';
    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      const item = draft.approvals.find((a) => a.id === req.params.id);
      if (item) {
        item.status = decision;
        item.resolvedAt = now;
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: now,
          actor: 'Human Operator',
          action: `${decision === 'approved' ? 'Approved' : 'Denied'} ${item.toolName}`,
          riskLevel: item.riskLevel,
          outcome: decision === 'approved' ? 'approved' : 'blocked',
          detail: item.actionTitle,
        });
      }
    });
    res.json({ state: updated });
  });

  app.post('/api/projects', (req, res) => {
    const { name, goal, summary = '' } = req.body as {
      name: string;
      goal: string;
      summary?: string;
    };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    const id = `proj-${Date.now()}`;
    const now = new Date().toISOString();
    const updated = updateState((draft) => {
      draft.projects.unshift({
        id,
        name: name.trim(),
        summary: summary.trim() || goal?.trim() || 'Active SAMAY workspace project.',
        status: 'active',
        updatedAt: now,
        goal: goal?.trim() || 'Define milestones and deliver verified outcomes.',
        tags: ['Workspace'],
      });
      draft.activeProjectId = id;
    });
    res.json({ state: updated });
  });

  app.patch('/api/projects/active', (req, res) => {
    const updated = updateState((draft) => {
      draft.activeProjectId = req.body.projectId ?? null;
    });
    res.json({ state: updated });
  });

  app.patch('/api/settings', (req, res) => {
    const validModes = ['cloud-first', 'hybrid', 'offline-only'] as const;
    const body = req.body || {};
    const updated = updateState((draft) => {
      const nextMode =
        typeof body.aiOperationMode === 'string' &&
        (validModes as readonly string[]).includes(body.aiOperationMode)
          ? (body.aiOperationMode as (typeof validModes)[number])
          : draft.settings.aiOperationMode;

      const nextLocalModel =
        typeof body.localModelId === 'string' && body.localModelId.trim().length <= 120
          ? body.localModelId.trim()
          : draft.settings.localModelId;

      draft.settings = {
        ...draft.settings,
        ...body,
        aiOperationMode: nextMode,
        localModelId: nextLocalModel,
        routingModels: {
          ...draft.settings.routingModels,
          ...(body.routingModels || {}),
        },
        hybridRouting: {
          ...draft.settings.hybridRouting,
          ...(body.hybridRouting || {}),
        },
        userProfile: {
          ...draft.settings.userProfile,
          ...(body.userProfile || {}),
        },
      };
    });
    res.json({ state: updated });
  });

  // 11b. BYOK Multi-Key Pool, Validation & Query-Aware Routing Preview
  app.get('/api/byok/status', (_req, res) => {
    res.json({ byok: getByokSummary() });
  });

  app.post('/api/byok/keys', async (req, res) => {
    const {
      provider,
      label = '',
      apiKey,
      validateNow = true,
    } = (req.body || {}) as {
      provider: 'gemini' | 'openrouter';
      label?: string;
      apiKey: string;
      validateNow?: boolean;
    };

    try {
      const added = addByokKey({ provider, label, apiKey });
      const validation = validateNow ? await validateByokKey(added.id) : null;
      const byok = getByokSummary();

      updateState((draft) => {
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actor: 'BYOK Vault',
          action: `Added ${provider.toUpperCase()} BYOK key "${added.label}"`,
          riskLevel: 'low',
          outcome: validation?.status === 'invalid' ? 'error' : 'completed',
          detail: validation
            ? `${added.maskedKey} · ${validation.message}`
            : `${added.maskedKey} stored in server memory.`,
        });
        draft.auditLogs = draft.auditLogs.slice(0, 60);
      });

      res.json({ key: added, validation, byok });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to add BYOK key.',
      });
    }
  });

  app.patch('/api/byok/keys/:id', (req, res) => {
    const { label, enabled, priority } = (req.body || {}) as {
      label?: string;
      enabled?: boolean;
      priority?: number;
    };
    try {
      const key = updateByokKey(req.params.id, { label, enabled, priority });
      res.json({ key, byok: getByokSummary() });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'API key not found.',
      });
    }
  });

  app.delete('/api/byok/keys/:id', (req, res) => {
    try {
      deleteByokKey(req.params.id);
      res.json({ byok: getByokSummary() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to delete API key.',
      });
    }
  });

  app.post('/api/byok/keys/:id/validate', async (req, res) => {
    try {
      const validation = await validateByokKey(req.params.id);
      res.json({ validation, byok: getByokSummary() });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Unable to validate API key.',
      });
    }
  });

  app.post('/api/byok/validate-all', async (_req, res) => {
    try {
      const results = await validateAllByokKeys();
      res.json({ results, byok: getByokSummary() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Bulk validation failed.',
      });
    }
  });

  app.post('/api/routing/preview', (req, res) => {
    const { query = '', hasAttachment = false } = (req.body || {}) as {
      query?: string;
      hasAttachment?: boolean;
    };
    if (!query.trim()) {
      res.status(400).json({ error: 'Enter a sample query to validate routing.' });
      return;
    }
    const preview = previewQueryRouting(query.trim(), Boolean(hasAttachment), getState());
    res.json({ preview });
  });

  app.post('/api/usage/local', (req, res) => {
    const {
      model = 'webgpu-local-llm',
      category = 'chat',
      inputTokens = 0,
      outputTokens = 0,
      latencyMs = 100,
    } = req.body as {
      model?: string;
      category?: 'chat' | 'coding' | 'research' | 'voice' | 'vision' | 'triage' | 'agents';
      inputTokens?: number;
      outputTokens?: number;
      latencyMs?: number;
    };
    const allowedCats = ['chat', 'coding', 'research', 'voice', 'vision', 'triage', 'agents'] as const;
    const safeCat = allowedCats.includes(category) ? category : 'chat';
    recordAiUsage({
      model: String(model).slice(0, 80),
      runtime: 'local',
      category: safeCat,
      inputTokens: Number(inputTokens) || 0,
      outputTokens: Number(outputTokens) || 0,
      latencyMs: Number(latencyMs) || 50,
    });
    res.json({ state: getState() });
  });

  // 12. Hands-Free MediaRecorder Voice-to-Text + Command Router (Open Jarvis × Kopila)
  app.post('/api/voice/handsfree', async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        language,
        transcript: directTranscript,
        speakReply = true,
        persona = 'auto',
        mood,
        voiceName,
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        language?: string;
        transcript?: string;
        speakReply?: boolean;
        persona?: JarvisPersonaId;
        mood?: MoodMode;
        voiceName?: VoiceName;
      };

      const currentState = getState();
      const langHint = language || currentState.settings.voiceLanguage || 'Multilingual';
      const activeMood: MoodMode = mood || currentState.settings.defaultMood || 'adaptive';
      const activeVoice: VoiceName = voiceName || currentState.settings.voiceName || 'Zephyr';

      let transcript = typeof directTranscript === 'string' ? directTranscript.trim() : '';
      if (!transcript && audioBase64) {
        transcript = await transcribeVoiceAudio(audioBase64, mimeType, langHint);
      }

      const cleaned = transcript.replace(/[\s.…]+/g, ' ').trim();
      if (!cleaned || cleaned.length < 2) {
        res.json({
          transcript: '',
          intent: 'chat',
          spokenReply: '',
          state: currentState,
        });
        return;
      }

      const validPersonas: JarvisPersonaId[] = [
        'auto',
        'kopila',
        'open-jarvis',
        'vibe-architect',
        'calm-companion',
      ];
      const safePersona: JarvisPersonaId = validPersonas.includes(persona) ? persona : 'auto';

      const cmd = await processHandsFreeVoiceCommand({
        state: currentState,
        transcript: cleaned,
        persona: safePersona,
        mood: activeMood,
      });

      const now = new Date().toISOString();
      const updated = updateState((draft) => {
        if (cmd.intent === 'set_reminder' && draft.privacyConsent.allowReminders) {
          const delayMs = Math.max(1, cmd.reminderDelayMinutes ?? 10) * 60 * 1000;
          const dueIso = new Date(Date.now() + delayMs).toISOString();
          const newRem: ReminderItem = {
            id: `rem-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            title: (cmd.reminderTitle || cleaned).slice(0, 120),
            dueAt: dueIso,
            repeat: 'none',
            completed: false,
            triggered: false,
            source: 'voice',
            createdAt: now,
          };
          draft.reminders.unshift(newRem);
        }

        if (cmd.intent === 'check_inbox' && draft.privacyConsent.allowInboxAnalysis) {
          for (const msg of draft.sandboxInbox) {
            msg.read = true;
          }
        }

        if (draft.privacyConsent.allowActivityLog) {
          draft.auditLogs.unshift({
            id: `audit-${Date.now()}`,
            timestamp: now,
            actor: 'Open Jarvis × Kopila',
            action: `Voice intent: ${cmd.intent}`,
            riskLevel: 'low',
            outcome: 'completed',
            detail: `${cleaned.slice(0, 90)} · ${cmd.adaptedTone || 'Adaptive'}`,
          });
          draft.auditLogs = draft.auditLogs.slice(0, 60);
        }
      });

      let replyAudioBase64: string | undefined;
      if (speakReply && cmd.spokenReply) {
        try {
          replyAudioBase64 = await synthesizeVoiceSpeech({
            text: cmd.spokenReply,
            voiceName: activeVoice,
            mood: activeMood,
          });
        } catch {
          // Graceful fallback: return text reply even if TTS temporarily fails
        }
      }

      res.json({
        transcript: cleaned,
        intent: cmd.intent,
        spokenReply: cmd.spokenReply,
        detectedSituation: cmd.detectedSituation,
        adaptedTone: cmd.adaptedTone,
        autoCapturePhoto: Boolean(cmd.autoCapturePhoto),
        audioBase64: replyAudioBase64,
        audioMimeType: replyAudioBase64 ? 'audio/wav' : undefined,
        state: updated,
      });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Hands-free voice processing failed.'),
      });
    }
  });

  // 13. Open-Source Vibe Coding Studio (Free Models Only + Pro Multi-Language Stack)
  app.post('/api/vibe-code/run', async (req, res) => {
    try {
      const { prompt, targetFileIds = [], modelId, languageStack, toolingMode } = req.body as {
        prompt: string;
        targetFileIds?: string[];
        modelId?: string;
        languageStack?: VibeLanguageStack;
        toolingMode?: VibeToolingMode;
      };
      if (!prompt || !prompt.trim()) {
        res.status(400).json({ error: 'Please describe what you want to build or refactor.' });
        return;
      }

      const result = await runVibeCodingAgent({
        state: getState(),
        prompt: prompt.trim(),
        targetFileIds: Array.isArray(targetFileIds) ? targetFileIds : [],
        modelId,
        languageStack,
        toolingMode,
      });

      const now = new Date().toISOString();
      const run: VibeCodeRun = {
        id: `vibe-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        prompt: prompt.trim(),
        modelUsed: result.modelUsed,
        languageStack: result.languageStack,
        toolingMode: result.toolingMode,
        plan: result.plan,
        summary: result.summary,
        proposedChanges: result.proposedChanges,
        applied: false,
        createdAt: now,
      };

      const updated = updateState((draft) => {
        draft.vibeCodeRuns.unshift(run);
        draft.vibeCodeRuns = draft.vibeCodeRuns.slice(0, 20);
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: now,
          actor: 'Vibe Coding Agent',
          action: `Drafted ${run.proposedChanges.length} ${result.languageStack.toUpperCase()} file change(s) via ${run.modelUsed}`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: prompt.trim().slice(0, 120),
        });
      });

      res.json({ run, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Vibe coding agent failed.'),
      });
    }
  });

  app.post('/api/vibe-code/apply', (req, res) => {
    const runId = typeof req.body?.runId === 'string' ? req.body.runId : '';
    const current = getState();
    const targetRun = current.vibeCodeRuns.find((r) => r.id === runId);
    if (!targetRun) {
      res.status(404).json({ error: 'Vibe coding run not found.' });
      return;
    }

    const now = new Date().toISOString();
    let appliedCount = 0;

    const updated = updateState((draft) => {
      const run = draft.vibeCodeRuns.find((r) => r.id === runId);
      if (!run) return;

      let codeFolder = draft.files.find(
        (f) => f.kind === 'folder' && f.parentId === null && f.name.toLowerCase() === 'vibe-code'
      );

      for (const change of run.proposedChanges) {
        const cleanName = change.path
          .split('/')
          .filter(Boolean)
          .pop()
          ?.trim()
          .replace(/[\\/]+/g, '');
        if (!cleanName || cleanName === '.' || cleanName === '..') continue;

        const clippedContent = String(change.content ?? '').slice(0, 500_000);
        const existing =
          (change.fileId && draft.files.find((f) => f.id === change.fileId && f.kind === 'file')) ||
          draft.files.find(
            (f) => f.kind === 'file' && f.name.toLowerCase() === cleanName.toLowerCase()
          );

        if (existing) {
          existing.content = clippedContent;
          existing.language = detectLanguage(existing.name);
          existing.sizeBytes = Buffer.byteLength(clippedContent, 'utf-8');
          existing.updatedAt = now;
          appliedCount += 1;
        } else {
          if (!codeFolder) {
            codeFolder = {
              id: `fld-vibe-${Date.now()}`,
              parentId: null,
              name: 'vibe-code',
              kind: 'folder',
              updatedAt: now,
              sizeBytes: 0,
            };
            draft.files.push(codeFolder);
          }
          draft.files.push({
            id: `file-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            parentId: codeFolder.id,
            name: cleanName.slice(0, 120),
            kind: 'file',
            content: clippedContent,
            language: detectLanguage(cleanName),
            updatedAt: now,
            sizeBytes: Buffer.byteLength(clippedContent, 'utf-8'),
          });
          appliedCount += 1;
        }
      }

      run.applied = true;
      draft.auditLogs.unshift({
        id: `audit-${Date.now()}`,
        timestamp: now,
        actor: 'Vibe Coding Agent',
        action: `Applied ${appliedCount} code file(s) to Workspace`,
        riskLevel: 'low',
        outcome: 'completed',
        detail: run.prompt.slice(0, 120),
      });
    });

    res.json({ appliedCount, state: updated });
  });

  // 14. Daily Latest Gemini + Free OpenRouter/OpenCode Models Auto-Updater
  const syncDailyFreeModelsCatalog = async (force: boolean) => {
    const current = getState();
    const lastCheckedMs = current.updateState.lastCheckedAt
      ? new Date(current.updateState.lastCheckedAt).getTime()
      : 0;
    const oneDayMs = 24 * 60 * 60 * 1000;

    if (!force && lastCheckedMs > 0 && Date.now() - lastCheckedMs < oneDayMs) {
      return current;
    }

    const now = new Date().toISOString();
    const coreGeminiModels: FreeModelInfo[] = [
      {
        id: 'gemini-4-hydrogen',
        name: 'Gemini 4 Flash (Hydrogen)',
        provider: 'Gemini Free',
        contextLength: 1_048_576,
        capabilities: ['Fast All-Rounder', 'XHIGH Reasoning', 'Vision', 'Search Grounding'],
        isFree: true,
        tier: 'free',
        category: 'chat',
        updatedAt: now,
      },
      {
        id: 'gemini-3.1-flash-lite',
        name: 'Gemini 3.1 Flash Lite',
        provider: 'Gemini Free',
        contextLength: 1_048_576,
        capabilities: ['Ultra-Fast Chat', 'High Free Quota', 'Voice Commands'],
        isFree: true,
        tier: 'free',
        category: 'chat',
        updatedAt: now,
      },
      {
        id: 'gemini-4-neon',
        name: 'Gemini 4 Pro (Neon)',
        provider: 'Gemini Latest',
        contextLength: 1_048_576,
        capabilities: ['Flagship Coding', 'STEM & Math', 'XHIGH Reasoning'],
        isFree: false,
        tier: 'latest-pro',
        category: 'coding',
        updatedAt: now,
      },
      {
        id: 'gemini-4-carbon',
        name: 'Gemini 4 Deep Reasoning (Carbon)',
        provider: 'Gemini Latest',
        contextLength: 1_048_576,
        capabilities: ['Deep Architecture', 'Root-Cause Debug', 'Security Audits'],
        isFree: false,
        tier: 'latest-pro',
        category: 'reasoning',
        updatedAt: now,
      },
      {
        id: 'gemini-4-argon',
        name: 'Gemini 4 Balanced Pro (Argon)',
        provider: 'Gemini Latest',
        contextLength: 1_048_576,
        capabilities: ['Structured Planning', 'Synthesis', 'HIGH Reasoning'],
        isFree: false,
        tier: 'latest-pro',
        category: 'reasoning',
        updatedAt: now,
      },
      {
        id: 'gemini-4-live',
        name: 'Gemini 4 Live Native Audio',
        provider: 'Gemini Free',
        contextLength: 131_072,
        capabilities: ['Real-Time Voice', 'Barge-In', 'Multilingual'],
        isFree: true,
        tier: 'free',
        category: 'voice',
        updatedAt: now,
      },
      {
        id: 'gemini-3.5-transcribe',
        name: 'Gemini 3.5 Transcribe',
        provider: 'Gemini Free',
        contextLength: 128_000,
        capabilities: ['Real-Time STT', 'English/Nepali/Hindi'],
        isFree: true,
        tier: 'free',
        category: 'voice',
        updatedAt: now,
      },
      {
        id: 'gemini-3.8-flash-lite-tts',
        name: 'Gemini 3.8 Flash Lite TTS',
        provider: 'Gemini Free',
        contextLength: 64_000,
        capabilities: ['Natural Speech', 'Mood Prosody'],
        isFree: true,
        tier: 'free',
        category: 'voice',
        updatedAt: now,
      },
    ];

    const openRouterFreeModels: FreeModelInfo[] = [];
    let liveSyncNote = 'Synced latest Gemini 4 + daily free OpenRouter open-source catalog.';

    try {
      const resp = await fetch('https://openrouter.ai/api/v1/models', {
        signal: AbortSignal.timeout(6500),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          data?: Array<{
            id: string;
            name?: string;
            context_length?: number;
            pricing?: { prompt?: string | number; completion?: string | number };
          }>;
        };
        const strictFree = (json.data || []).filter((m) => {
          if (typeof m.id !== 'string' || !m.id.includes('/')) return false;
          const p = Number(m.pricing?.prompt ?? 1);
          const c = Number(m.pricing?.completion ?? 1);
          return (p === 0 && c === 0) || m.id.endsWith(':free');
        });

        const preferredKeywords = [
          'coder',
          'qwen',
          'deepseek',
          'llama',
          'gemma',
          'mistral',
          'devstral',
          'nemotron',
          'kimi',
          'glm',
          'phi',
          'opencode',
        ];
        strictFree.sort((a, b) => {
          const aScore = preferredKeywords.some((k) => a.id.toLowerCase().includes(k)) ? 1 : 0;
          const bScore = preferredKeywords.some((k) => b.id.toLowerCase().includes(k)) ? 1 : 0;
          if (bScore !== aScore) return bScore - aScore;
          return (b.context_length ?? 0) - (a.context_length ?? 0);
        });

        for (const m of strictFree.slice(0, 48)) {
          const lowerId = m.id.toLowerCase();
          const isCoder =
            lowerId.includes('coder') || lowerId.includes('devstral') || lowerId.includes('codestral');
          const isReasoning =
            lowerId.includes('r1') ||
            lowerId.includes('think') ||
            lowerId.includes('reason') ||
            lowerId.includes('nemotron');
          const isVision =
            lowerId.includes('vl') || lowerId.includes('vision') || lowerId.includes('multimodal');

          openRouterFreeModels.push({
            id: m.id,
            name: (m.name || m.id).replace(/\s*\(free\)\s*/i, '').trim(),
            provider:
              isCoder || lowerId.includes('qwen') ? 'OpenCode Open-Source' : 'OpenRouter Free',
            contextLength: m.context_length || 65_536,
            capabilities: isCoder
              ? ['Open-Source Coding', 'Refactor & Debug', 'Free Tier']
              : isReasoning
              ? ['Deep Reasoning', 'Step-by-Step Analysis', 'Free Tier']
              : isVision
              ? ['Vision & Multimodal', 'Open-Source', 'Free Tier']
              : ['Open-Source Chat', 'Fast Fallback', 'Free Tier'],
            isFree: true,
            tier: 'free',
            category: isCoder
              ? 'coding'
              : isReasoning
              ? 'reasoning'
              : isVision
              ? 'multimodal'
              : 'chat',
            updatedAt: now,
          });
        }

        if (openRouterFreeModels.length > 0) {
          liveSyncNote = `Daily sync complete: ${openRouterFreeModels.length} zero-cost OpenRouter/OpenCode models + ${coreGeminiModels.length} latest Gemini models.`;
        }
      }
    } catch {
      // Curated zero-cost open-source fallback list when outbound OpenRouter registry times out
      openRouterFreeModels.push(
        {
          id: 'qwen/qwen3-coder:free',
          name: 'Qwen 3 Coder (OpenCode)',
          provider: 'OpenCode Open-Source',
          contextLength: 262_144,
          capabilities: ['Open-Source Coding', 'Multi-File Edits', 'Free Tier'],
          isFree: true,
          tier: 'free',
          category: 'coding',
          updatedAt: now,
        },
        {
          id: 'deepseek/deepseek-r1:free',
          name: 'DeepSeek R1 Open',
          provider: 'OpenRouter Free',
          contextLength: 163_840,
          capabilities: ['Deep Reasoning', 'Architecture', 'Free Tier'],
          isFree: true,
          tier: 'free',
          category: 'reasoning',
          updatedAt: now,
        },
        {
          id: 'meta-llama/llama-3.3-70b-instruct:free',
          name: 'Llama 3.3 70B Instruct',
          provider: 'OpenRouter Free',
          contextLength: 131_072,
          capabilities: ['General Chat', 'Fast Fallback', 'Free Tier'],
          isFree: true,
          tier: 'free',
          category: 'chat',
          updatedAt: now,
        },
        {
          id: 'google/gemma-3-27b-it:free',
          name: 'Gemma 3 27B Instruct',
          provider: 'OpenRouter Free',
          contextLength: 131_072,
          capabilities: ['Multilingual', 'Vision & Chat', 'Free Tier'],
          isFree: true,
          tier: 'free',
          category: 'multimodal',
          updatedAt: now,
        },
        {
          id: 'mistralai/devstral-small:free',
          name: 'Mistral Devstral Small',
          provider: 'OpenCode Open-Source',
          contextLength: 131_072,
          capabilities: ['Agentic Coding', 'Fast Patches', 'Free Tier'],
          isFree: true,
          tier: 'free',
          category: 'coding',
          updatedAt: now,
        },
        {
          id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1:free',
          name: 'Nemotron Ultra 253B',
          provider: 'OpenRouter Free',
          contextLength: 131_072,
          capabilities: ['Deep Reasoning', 'STEM & Analysis', 'Free Tier'],
          isFree: true,
          tier: 'free',
          category: 'reasoning',
          updatedAt: now,
        }
      );
      liveSyncNote = 'Loaded built-in latest Gemini + free open-source fallback catalog.';
    }

    const mergedModels = [...coreGeminiModels, ...openRouterFreeModels];

    return updateState((draft) => {
      draft.updateState = {
        appVersion: draft.updateState.appVersion || '2.5.0',
        latestAppVersion: '2.5.0',
        lastCheckedAt: now,
        updateAvailable: false,
        notes: liveSyncNote,
        freeModels: mergedModels,
      };
    });
  };

  app.get('/api/updates/check', async (req, res) => {
    const force = req.query.force === '1';
    const updated = await syncDailyFreeModelsCatalog(force);
    res.json({ updateState: updated.updateState, state: updated });
  });

  // 15. Exact-Time Reminders CRUD
  app.post('/api/reminders', (req, res) => {
    const {
      title,
      dueAt,
      repeat = 'none',
      source = 'manual',
    } = req.body as {
      title: string;
      dueAt: string;
      repeat?: 'none' | 'daily' | 'weekly';
      source?: 'manual' | 'voice';
    };

    if (!title?.trim()) {
      res.status(400).json({ error: 'Reminder title is required.' });
      return;
    }
    const parsedDue = new Date(dueAt);
    if (Number.isNaN(parsedDue.getTime())) {
      res.status(400).json({ error: 'Valid reminder date and time are required.' });
      return;
    }

    const now = new Date().toISOString();
    const reminder: ReminderItem = {
      id: `rem-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      title: title.trim().slice(0, 140),
      dueAt: parsedDue.toISOString(),
      repeat: repeat === 'daily' || repeat === 'weekly' ? repeat : 'none',
      completed: false,
      triggered: false,
      source: source === 'voice' ? 'voice' : 'manual',
      createdAt: now,
    };

    const updated = updateState((draft) => {
      draft.reminders.unshift(reminder);
    });
    res.json({ reminder, state: updated });
  });

  app.patch('/api/reminders/:id', (req, res) => {
    const patch = req.body as Partial<ReminderItem>;
    const updated = updateState((draft) => {
      const target = draft.reminders.find((r) => r.id === req.params.id);
      if (!target) return;
      if (typeof patch.title === 'string' && patch.title.trim()) {
        target.title = patch.title.trim().slice(0, 140);
      }
      if (typeof patch.dueAt === 'string' && !Number.isNaN(new Date(patch.dueAt).getTime())) {
        target.dueAt = new Date(patch.dueAt).toISOString();
      }
      if (typeof patch.completed === 'boolean') target.completed = patch.completed;
      if (typeof patch.triggered === 'boolean') target.triggered = patch.triggered;
      if (patch.repeat === 'none' || patch.repeat === 'daily' || patch.repeat === 'weekly') {
        target.repeat = patch.repeat;
      }
    });
    res.json({ state: updated });
  });

  app.delete('/api/reminders/:id', (req, res) => {
    const updated = updateState((draft) => {
      draft.reminders = draft.reminders.filter((r) => r.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  // 16. Private Sandboxed Inbox (Emails & Messages — Strictly Local Sandbox + AI Urgency Triage)
  app.post('/api/sandbox-inbox', async (req, res) => {
    const {
      channel = 'email',
      sender,
      subject,
      body,
    } = req.body as {
      channel?: 'email' | 'message';
      sender: string;
      subject: string;
      body: string;
    };

    if (!sender?.trim() || !body?.trim()) {
      res.status(400).json({ error: 'Sender and message content are required.' });
      return;
    }

    const baseItem: SandboxMessage = {
      id: `smsg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      channel: channel === 'message' ? 'message' : 'email',
      sender: sender.trim().slice(0, 100),
      subject: (subject || 'Direct Message').trim().slice(0, 140),
      body: body.trim().slice(0, 4000),
      receivedAt: new Date().toISOString(),
      read: false,
      sourceName: 'Local Sandbox',
    };

    let finalItem = baseItem;
    let scheduledNotif = null;
    if (getState().privacyConsent.allowInboxAnalysis) {
      const triaged = await triageMessageAndScheduleNotification(baseItem);
      finalItem = triaged.analyzedMessage;
      scheduledNotif = triaged.notification;
    }

    const updated = updateState((draft) => {
      draft.sandboxInbox.unshift(finalItem);
      draft.sandboxInbox = draft.sandboxInbox.slice(0, 60);
      if (scheduledNotif) {
        draft.notifications.unshift(scheduledNotif);
        draft.notifications = draft.notifications.slice(0, 40);
      }
    });

    res.json({ message: finalItem, notification: scheduledNotif, state: updated });
  });

  app.post('/api/sandbox-inbox/summarize', async (_req, res) => {
    try {
      const current = getState();
      if (!current.privacyConsent.allowInboxAnalysis) {
        res.status(403).json({
          error: 'Enable Inbox Analysis in Privacy Sandbox Controls to let SAMAY summarize your messages.',
        });
        return;
      }

      if (current.sandboxInbox.length === 0) {
        res.json({ summary: 'Your private sandbox inbox is empty right now.', state: current });
        return;
      }

      const ai = getGeminiClient();
      const digest = current.sandboxInbox
        .slice(0, 8)
        .map(
          (m) =>
            `[${m.channel.toUpperCase()}${m.read ? '' : ' UNREAD'}] From: ${m.sender} | Subject: ${m.subject} | Body: ${m.body}`
        )
        .join('\n\n');

      const { result: response } = await withGeminiRetryAndFallback({
        primaryModel: 'gemini-3.1-flash-lite',
        run: (model, client) =>
          client.models.generateContent({
            model,
            contents: `You are SAMAY's private local inbox reader. Summarize the user's private sandbox emails and messages clearly in 3-5 concise spoken-friendly sentences, highlighting urgent actions or replies needed. Do not use raw markdown symbols.\n\n${digest}`,
          }),
      });

      const summary = response.text?.trim() || 'Checked your private sandbox inbox.';
      const updated = updateState((draft) => {
        for (const msg of draft.sandboxInbox) {
          msg.read = true;
        }
      });

      res.json({ summary, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Unable to summarize sandbox inbox.'),
      });
    }
  });

  app.delete('/api/sandbox-inbox/:id', (req, res) => {
    const updated = updateState((draft) => {
      draft.sandboxInbox = draft.sandboxInbox.filter((m) => m.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  app.post('/api/sandbox-inbox/:id/analyze', async (req, res) => {
    const current = getState();
    const target = current.sandboxInbox.find((m) => m.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (!current.privacyConsent.allowInboxAnalysis) {
      res.status(403).json({
        error: 'Enable Inbox Analysis in Privacy Sandbox Controls to analyze message urgency.',
      });
      return;
    }

    const { analyzedMessage, notification } = await triageMessageAndScheduleNotification(target);
    const updated = updateState((draft) => {
      const idx = draft.sandboxInbox.findIndex((m) => m.id === req.params.id);
      if (idx !== -1) draft.sandboxInbox[idx] = analyzedMessage;
      draft.notifications.unshift(notification);
      draft.notifications = draft.notifications.slice(0, 40);
    });

    res.json({ notification, state: updated });
  });

  // 16b. Background Email/Message API Polling Service & Scheduled Notifications
  app.post('/api/polling/sources', async (req, res) => {
    const {
      name,
      channel = 'email',
      endpointUrl,
      intervalSeconds = 60,
      authHeaderName = 'Authorization',
      authToken,
      authEnvVar,
    } = req.body as {
      name: string;
      channel?: 'email' | 'message';
      endpointUrl: string;
      intervalSeconds?: number;
      authHeaderName?: string;
      authToken?: string;
      authEnvVar?: string;
    };

    if (!name?.trim() || !endpointUrl?.trim()) {
      res.status(400).json({ error: 'Source name and HTTPS API endpoint URL are required.' });
      return;
    }

    const validation = await validatePublicPollUrl(endpointUrl);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const cleanEnvVar = authEnvVar?.trim() || undefined;
    if (cleanEnvVar && !isValidEnvVarName(cleanEnvVar)) {
      res.status(400).json({
        error: 'Invalid server environment variable name (use uppercase letters, digits, underscores; internal keys are restricted).',
      });
      return;
    }

    const cleanHeader =
      typeof authHeaderName === 'string' && /^[A-Za-z0-9-]{2,48}$/.test(authHeaderName.trim())
        ? authHeaderName.trim()
        : 'Authorization';

    const clampedInterval = Math.max(30, Math.min(3600, Math.round(Number(intervalSeconds) || 60)));
    const sourceId = `poll-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const hasSessionToken = typeof authToken === 'string' && authToken.trim().length > 0;
    if (hasSessionToken) {
      setPollSourceToken(sourceId, authToken);
    }

    const source: MessagePollSource = {
      id: sourceId,
      name: name.trim().slice(0, 80),
      channel: channel === 'message' ? 'message' : 'email',
      endpointUrl: validation.url.toString(),
      authHeaderName: cleanHeader,
      authEnvVar: cleanEnvVar,
      hasAuthToken: hasSessionToken || Boolean(cleanEnvVar),
      intervalSeconds: clampedInterval,
      enabled: true,
      lastStatus: 'idle',
      itemsImportedCount: 0,
    };

    const updated = updateState((draft) => {
      draft.pollSources.unshift(source);
      draft.pollSources = draft.pollSources.slice(0, 20);
    });

    res.json({ source, state: updated });
  });

  app.patch('/api/polling/sources/:id', (req, res) => {
    const patch = req.body as { enabled?: boolean; intervalSeconds?: number; name?: string };
    const updated = updateState((draft) => {
      const target = draft.pollSources.find((s) => s.id === req.params.id);
      if (!target) return;
      if (typeof patch.enabled === 'boolean') target.enabled = patch.enabled;
      if (typeof patch.intervalSeconds === 'number') {
        target.intervalSeconds = Math.max(30, Math.min(3600, Math.round(patch.intervalSeconds)));
      }
      if (typeof patch.name === 'string' && patch.name.trim()) {
        target.name = patch.name.trim().slice(0, 80);
      }
    });
    res.json({ state: updated });
  });

  app.delete('/api/polling/sources/:id', (req, res) => {
    deletePollSourceToken(req.params.id);
    const updated = updateState((draft) => {
      draft.pollSources = draft.pollSources.filter((s) => s.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  app.patch('/api/polling/toggle', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const updated = updateState((draft) => {
      draft.pollingEnabled = enabled;
    });
    res.json({ state: updated });
  });

  app.post('/api/polling/run', async (req, res) => {
    const current = getState();
    if (!current.privacyConsent.allowInboxAnalysis) {
      res.status(403).json({
        error: 'Enable Inbox Analysis in Privacy Sandbox Controls before polling external message APIs.',
      });
      return;
    }

    const sourceId = typeof req.body?.sourceId === 'string' ? req.body.sourceId : undefined;
    const targets = sourceId
      ? current.pollSources.filter((s) => s.id === sourceId)
      : current.pollSources.filter((s) => s.enabled);

    let importedCount = 0;
    let scheduledCount = 0;
    const errors: string[] = [];

    for (const src of targets) {
      const result = await pollSingleSource(src.id);
      importedCount += result.importedCount;
      scheduledCount += result.scheduledCount;
      if (result.error) errors.push(`${src.name}: ${result.error}`);
    }

    res.json({
      importedCount,
      scheduledCount,
      errors,
      state: getState(),
    });
  });

  app.patch('/api/notifications/:id', (req, res) => {
    const patch = req.body as { delivered?: boolean; dismissed?: boolean };
    const updated = updateState((draft) => {
      const target = draft.notifications.find((n) => n.id === req.params.id);
      if (!target) return;
      if (typeof patch.delivered === 'boolean') target.delivered = patch.delivered;
      if (typeof patch.dismissed === 'boolean') target.dismissed = patch.dismissed;
    });
    res.json({ state: updated });
  });

  app.delete('/api/notifications/:id', (req, res) => {
    const updated = updateState((draft) => {
      draft.notifications = draft.notifications.filter((n) => n.id !== req.params.id);
    });
    res.json({ state: updated });
  });

  // 17. Privacy Sandbox Consent & Stealth/Game Mode
  app.patch('/api/privacy', (req, res) => {
    const patch = req.body as Partial<PrivacyConsentSettings>;
    const updated = updateState((draft) => {
      const keys: Array<keyof PrivacyConsentSettings> = [
        'sandboxLocked',
        'allowBackgroundListening',
        'allowCamera',
        'allowReminders',
        'allowInboxAnalysis',
        'allowActivityLog',
        'stealthGameMode',
      ];
      for (const k of keys) {
        if (typeof patch[k] === 'boolean') {
          draft.privacyConsent[k] = patch[k] as boolean;
        }
      }
    });
    res.json({ state: updated });
  });

  // 18. Camera Photo Capture -> Private Workspace Media + Gemini Vision Analysis
  app.post('/api/camera/capture', async (req, res) => {
    try {
      const { imageDataUrl, prompt } = req.body as { imageDataUrl: string; prompt?: string };
      const current = getState();
      if (!current.privacyConsent.allowCamera) {
        res.status(403).json({
          error: 'Camera access is locked in Privacy Sandbox Controls. Enable Camera Consent first.',
        });
        return;
      }

      if (!imageDataUrl || !isSafeWorkspaceDataUrl(imageDataUrl)) {
        res.status(400).json({ error: 'Valid JPEG/PNG image data URL is required.' });
        return;
      }

      const base64Part = imageDataUrl.split(',')[1] || '';
      const analysis = await analyzeCameraCapture(base64Part, prompt);

      const now = new Date().toISOString();
      const stamp = now.replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `samay-cam-${stamp}.jpg`;
      const fileId = `file-cam-${Date.now()}`;

      const updated = updateState((draft) => {
        let mediaFolder = draft.files.find(
          (f) => f.kind === 'folder' && f.parentId === null && f.name.toLowerCase() === 'media'
        );
        if (!mediaFolder) {
          mediaFolder = {
            id: 'fld-media',
            parentId: null,
            name: 'media',
            kind: 'folder',
            updatedAt: now,
            sizeBytes: 0,
          };
          draft.files.push(mediaFolder);
        }

        draft.files.push({
          id: fileId,
          parentId: mediaFolder.id,
          name: fileName,
          kind: 'file',
          language: 'image',
          mimeType: 'image/jpeg',
          dataUrl: imageDataUrl,
          content: analysis,
          updatedAt: now,
          sizeBytes: Math.round((base64Part.length * 3) / 4),
        });

        if (draft.privacyConsent.allowActivityLog) {
          draft.auditLogs.unshift({
            id: `audit-${Date.now()}`,
            timestamp: now,
            actor: 'Camera Sandbox',
            action: `Captured ${fileName} locally`,
            riskLevel: 'low',
            outcome: 'completed',
            detail: analysis.slice(0, 120),
          });
        }
      });

      const node = updated.files.find((f) => f.id === fileId)!;
      res.json({ node, analysis, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Camera capture analysis failed.'),
      });
    }
  });

  // 19. Social Media Showcase & Project Promotion AI Generator
  app.post('/api/social/generate-post', async (req, res) => {
    try {
      const {
        title,
        summary = '',
        platform = 'linkedin',
        tone = 'founder',
        demoUrl,
        repoUrl,
        tags = [],
      } = req.body as {
        title: string;
        summary?: string;
        platform?: 'x' | 'linkedin' | 'facebook' | 'instagram' | 'reddit' | 'whatsapp';
        tone?: 'founder' | 'technical' | 'storytelling' | 'bilingual';
        demoUrl?: string;
        repoUrl?: string;
        tags?: string[];
      };

      if (!title || typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Project title is required.' });
        return;
      }

      const validPlatforms = ['x', 'linkedin', 'facebook', 'instagram', 'reddit', 'whatsapp'] as const;
      const validTones = ['founder', 'technical', 'storytelling', 'bilingual'] as const;
      const safePlatform = validPlatforms.includes(platform) ? platform : 'linkedin';
      const safeTone = validTones.includes(tone) ? tone : 'founder';
      const state = getState();

      const pack = await generateSocialPromoPack({
        title: title.trim().slice(0, 120),
        summary: String(summary || '').trim().slice(0, 600),
        platform: safePlatform,
        tone: safeTone,
        demoUrl: typeof demoUrl === 'string' ? demoUrl.trim().slice(0, 300) : undefined,
        repoUrl: typeof repoUrl === 'string' ? repoUrl.trim().slice(0, 300) : undefined,
        tags: Array.isArray(tags) ? tags.slice(0, 10).map((t) => String(t).slice(0, 40)) : [],
        authorName: state.settings.userProfile.name,
      });

      res.json(pack);
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Could not generate promotional post.'),
      });
    }
  });

  // 16. AI Tone & Personality Manager Controls & On-Demand Live Analysis
  app.patch('/api/tone/config', (req, res) => {
    const validStyles: PersonalityStyle[] = [
      'professional',
      'casual',
      'empathetic',
      'technical',
      'concise',
      'playful',
    ];
    const body = req.body as {
      autoAdapt?: boolean;
      lockedStyle?: PersonalityStyle | null;
      empathyBoost?: boolean;
    };

    const updated = updateState((draft) => {
      if (typeof body.autoAdapt === 'boolean') {
        draft.toneProfile.autoAdapt = body.autoAdapt;
      }
      if (typeof body.empathyBoost === 'boolean') {
        draft.toneProfile.empathyBoost = body.empathyBoost;
      }
      if (body.lockedStyle === null) {
        draft.toneProfile.lockedStyle = null;
      } else if (
        typeof body.lockedStyle === 'string' &&
        validStyles.includes(body.lockedStyle as PersonalityStyle)
      ) {
        const style = body.lockedStyle as PersonalityStyle;
        draft.toneProfile.lockedStyle = style;
        draft.toneProfile.autoAdapt = false;
        const styleToMood: Record<PersonalityStyle, MoodMode> = {
          professional: 'professional',
          casual: 'relaxed',
          empathetic: 'calm',
          technical: 'focused',
          concise: 'direct',
          playful: 'brainstorming',
        };
        const manualSnap: ToneAdaptationSnapshot = {
          id: `tone-manual-${Date.now()}`,
          emotionalState: 'focused',
          detectedContext: 'Manual personality selection',
          recommendedStyle: style,
          mappedMood: styleToMood[style],
          confidence: 100,
          rationale: `Conversational personality set to ${style}.`,
          styleDirective: PERSONALITY_STYLE_GUIDANCE[style],
          source: 'manual',
          updatedAt: new Date().toISOString(),
        };
        draft.toneProfile.currentSnapshot = manualSnap;
        draft.toneProfile.history = [manualSnap, ...(draft.toneProfile.history || [])].slice(0, 12);
      }
    });

    res.json({ toneProfile: updated.toneProfile, state: updated });
  });

  app.post('/api/tone/analyze', async (req, res) => {
    try {
      const { message, source = 'chat' } = req.body as {
        message?: string;
        source?: 'chat' | 'live-voice' | 'manual';
      };
      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Message text is required for tone analysis.' });
        return;
      }
      const state = getState();
      const activeProjectName = state.projects.find((p) => p.id === state.activeProjectId)?.name;
      const snapshot = await analyzeToneAndPersonality({
        message: message.trim(),
        config: state.toneProfile,
        source: source === 'live-voice' ? 'live-voice' : 'chat',
        activeProjectName,
      });
      const updated = updateState((draft) => {
        draft.toneProfile.currentSnapshot = snapshot;
        draft.toneProfile.history = [snapshot, ...(draft.toneProfile.history || [])].slice(0, 12);
      });
      res.json({ snapshot, toneProfile: updated.toneProfile, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Tone analysis failed.'),
      });
    }
  });

  // 17. Public Shareable Links for Projects, Vibe Coding Runs & Research Reports
  app.post('/api/shares', async (req, res) => {
    try {
      const {
        sourceType = 'project',
        sourceId = '',
        title,
        summary = '',
        rawContent = '',
        tags = [],
        demoUrl,
        repoUrl,
        metadata,
      } = req.body as {
        sourceType?: SharedArtifact['sourceType'];
        sourceId?: string;
        title?: string;
        summary?: string;
        rawContent?: string;
        tags?: string[];
        demoUrl?: string;
        repoUrl?: string;
        metadata?: SharedArtifact['metadata'];
      };

      if (!title || typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Title is required to generate a shareable link.' });
        return;
      }

      const validTypes: SharedArtifact['sourceType'][] = [
        'project',
        'vibe-code',
        'research',
        'website-item',
      ];
      const safeType = validTypes.includes(sourceType) ? sourceType : 'project';

      const state = getState();
      const baseSlug = title
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
      const shortHash = crypto.randomBytes(3).toString('hex');
      const slug = `${baseSlug || 'samay-share'}-${shortHash}`;

      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
      const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;
      const publicUrl = `${proto}://${host}/share/${slug}`;

      const generated = await generateShareableSummaryAndHashtags({
        sourceType: safeType,
        title: title.trim().slice(0, 180),
        summary: String(summary || title).trim().slice(0, 1000),
        rawContent: typeof rawContent === 'string' ? rawContent.slice(0, 4000) : undefined,
        tags: Array.isArray(tags) ? tags.slice(0, 10).map((t) => String(t).slice(0, 40)) : [],
        authorName: state.settings.userProfile.name,
        publicUrl,
        metadata,
      });

      const share: SharedArtifact = {
        id: `shr-${Date.now()}-${shortHash}`,
        slug,
        sourceType: safeType,
        sourceId: String(sourceId || '').slice(0, 120),
        title: title.trim().slice(0, 180),
        summary: String(summary || title).trim().slice(0, 1000),
        markdownSummary: generated.markdownSummary,
        socialSnippet: generated.socialSnippet,
        hashtags: generated.hashtags,
        demoUrl: typeof demoUrl === 'string' && demoUrl.trim() ? demoUrl.trim().slice(0, 300) : undefined,
        repoUrl: typeof repoUrl === 'string' && repoUrl.trim() ? repoUrl.trim().slice(0, 300) : undefined,
        authorName: state.settings.userProfile.name || 'SAMAY Builder',
        authorHandle: state.settings.userProfile.handle || undefined,
        metadata,
        createdAt: new Date().toISOString(),
        views: 0,
      };

      const updated = updateState((draft) => {
        draft.sharedArtifacts = [share, ...(draft.sharedArtifacts || [])].slice(0, 60);
      });

      res.json({ share, publicUrl, state: updated });
    } catch (err) {
      res.status(getGeminiHttpStatus(err)).json({
        error: formatGeminiApiError(err, 'Unable to create public share link.'),
      });
    }
  });

  app.get('/api/public/share/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const state = getState();
    const found = (state.sharedArtifacts || []).find((s) => s.slug === slug);
    if (!found) {
      res.status(404).json({ error: 'Shared showcase not found.' });
      return;
    }
    updateState((draft) => {
      const target = (draft.sharedArtifacts || []).find((s) => s.slug === slug);
      if (target) target.views += 1;
    });
    res.json({ share: { ...found, views: found.views + 1 } });
  });

  app.get('/share/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim();
    const state = getState();
    const found = (state.sharedArtifacts || []).find((s) => s.slug === slug);
    const esc = (v: string) =>
      v
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    if (!found) {
      res.status(404).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>Not Found — SAMAY</title><meta name="viewport" content="width=device-width,initial-scale=1"/><style>body{font-family:system-ui,sans-serif;background:#071913;color:#ecfdf5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;}a{color:#34d399;}</style></head><body><main><h1>Showcase link not found</h1><p>This SAMAY public link does not exist or was removed.</p><p><a href="/">Open SAMAY Workspace</a></p></main></body></html>`);
      return;
    }

    updateState((draft) => {
      const target = (draft.sharedArtifacts || []).find((s) => s.slug === slug);
      if (target) target.views += 1;
    });

    const typeTitle: Record<SharedArtifact['sourceType'], string> = {
      project: 'Project Showcase',
      'vibe-code': 'Vibe Coding Build',
      research: 'Grounded Research Summary',
      'website-item': 'Portfolio Showcase',
    };

    const mdLines = found.markdownSummary.split('\n').map((line) => {
      const t = line.trim();
      if (t.startsWith('### ')) return `<h3>${esc(t.slice(4))}</h3>`;
      if (t.startsWith('## ')) return `<h2>${esc(t.slice(3))}</h2>`;
      if (t.startsWith('# ')) return `<h1>${esc(t.slice(2))}</h1>`;
      if (t.startsWith('- ') || t.startsWith('* ')) return `<li>${esc(t.slice(2))}</li>`;
      if (!t) return '<br/>';
      return `<p>${esc(t)}</p>`;
    });

    const safeDemo = found.demoUrl && /^https?:\/\//i.test(found.demoUrl) ? found.demoUrl : '';
    const safeRepo = found.repoUrl && /^https?:\/\//i.test(found.repoUrl) ? found.repoUrl : '';
    const hashtagsText = found.hashtags.map((h) => `#${h}`).join(' ');

    res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(found.title)} — ${esc(typeTitle[found.sourceType])}</title>
  <meta name="description" content="${esc(found.socialSnippet || found.summary)}" />
  <meta property="og:title" content="${esc(found.title)}" />
  <meta property="og:description" content="${esc(found.socialSnippet || found.summary)}" />
  <meta property="og:type" content="article" />
  <meta name="twitter:card" content="summary_large_image" />
  <style>
    body{margin:0;font-family:"Plus Jakarta Sans",system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;line-height:1.65;}
    .wrap{max-width:780px;margin:48px auto;padding:0 20px;}
    .card{background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:32px;box-shadow:0 12px 32px rgba(15,23,42,0.06);}
    .meta{font-size:12px;color:#64748b;margin-bottom:10px;}
    h1{font-size:28px;line-height:1.25;margin:0 0 12px;letter-spacing:-0.02em;}
    h2{font-size:18px;margin:20px 0 8px;}
    h3{font-size:15px;margin:16px 0 6px;}
    .content{margin-top:20px;padding-top:20px;border-top:1px solid #e2e8f0;font-size:15px;color:#334155;}
    .content li{margin:6px 0 6px 18px;}
    .tags{margin-top:20px;font-family:ui-monospace,monospace;font-size:13px;color:#0e3a5d;}
    .actions{margin-top:24px;display:flex;flex-wrap:wrap;gap:10px;}
    .btn{display:inline-block;padding:10px 16px;border-radius:10px;font-size:13px;font-weight:600;text-decoration:none;border:1px solid #cbd5e1;color:#0f172a;}
    .btn.primary{background:#0e3a5d;color:#fff;border-color:#0e3a5d;}
  </style>
</head>
<body>
  <main class="wrap">
    <article class="card">
      <div class="meta">${esc(typeTitle[found.sourceType])} &middot; By ${esc(found.authorName)}${found.authorHandle ? ` (@${esc(found.authorHandle)})` : ''} &middot; ${new Date(found.createdAt).toLocaleDateString()}</div>
      <h1>${esc(found.title)}</h1>
      <p style="margin:0;color:#475569;font-size:15px;">${esc(found.summary)}</p>
      <div class="content">${mdLines.join('\n')}</div>
      ${hashtagsText ? `<div class="tags">${esc(hashtagsText)}</div>` : ''}
      <div class="actions">
        <a class="btn primary" href="/">Open SAMAY OS</a>
        ${safeDemo ? `<a class="btn" href="${esc(safeDemo)}" target="_blank" rel="noopener noreferrer">View Live Demo</a>` : ''}
        ${safeRepo ? `<a class="btn" href="${esc(safeRepo)}" target="_blank" rel="noopener noreferrer">View Source Code</a>` : ''}
      </div>
    </article>
  </main>
</body>
</html>`);
  });

  // Create HTTP server before Vite so both Gemini Live Voice and Vite (when enabled) share port 3000
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Vite middleware in dev; static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    if (reqUrl.pathname === '/api/live-voice') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
      return;
    }
    // Preserve Vite HMR WebSocket upgrades when HMR is enabled on httpServer
    const proto = String(request.headers['sec-websocket-protocol'] || '');
    if (proto.includes('vite-hmr') || reqUrl.searchParams.has('token')) {
      return;
    }
    socket.destroy();
  });

  wss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    const state = getState();
    const voiceParam = (reqUrl.searchParams.get('voice') || state.settings.voiceName || 'Zephyr') as VoiceName;
    const moodParam = (reqUrl.searchParams.get('mood') || state.settings.defaultMood || 'adaptive') as MoodMode;
    const personaParam = (reqUrl.searchParams.get('persona') || 'auto') as JarvisPersonaId;
    const validVoices: VoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
    const validPersonas: JarvisPersonaId[] = [
      'auto',
      'kopila',
      'open-jarvis',
      'vibe-architect',
      'calm-companion',
    ];
    const voiceName = validVoices.includes(voiceParam) ? voiceParam : 'Zephyr';
    const personaId: JarvisPersonaId = validPersonas.includes(personaParam) ? personaParam : 'auto';

    const { systemInstruction } = assembleSystemContext(
      state,
      moodParam,
      'Live real-time Open Jarvis × Kopila continuous voice conversation with the user.'
    );

    const liveSystemPrompt = [
      JARVIS_PERSONA_INSTRUCTIONS[personaId],
      systemInstruction,
      `OPEN JARVIS × KOPILA CONTINUOUS VOICE RULES:
1. Continuously read how the user is speaking (tone, urgency, energy, stress, casualness, English/Nepali/Hindi language mix) and shift your spoken persona and cadence dynamically to match their situation.
2. Keep spoken turns natural and crisp (1-3 sentences unless asked to explain deeply). Never read out raw markdown symbols, asterisks, or bullet characters.
3. Support full continuous back-and-forth conversation; if the user interrupts, adapt smoothly.
4. When the user asks to set a reminder, switch day/night theme, navigate to files/vibe-coding/research/website/settings, or take a photo, call the matching Open Jarvis tool immediately and confirm aloud.`,
    ].join('\n\n');

    const jarvisLiveTools: FunctionDeclaration[] = [
      {
        name: 'setReminder',
        description: 'Creates a personal reminder in SAMAY for the user.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING, description: 'What to remind the user about.' },
            delayMinutes: {
              type: Type.NUMBER,
              description: 'Minutes from now until the reminder triggers (default 10).',
            },
          },
          required: ['title'],
        },
      },
      {
        name: 'switchTheme',
        description: 'Switches SAMAY between light/day mode and dark/night mode.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            mode: {
              type: Type.STRING,
              description: 'Requested theme: light, dark, or toggle.',
            },
          },
        },
      },
      {
        name: 'navigateWorkspace',
        description: 'Opens a section inside SAMAY OS (files, vibe-code, website, research, agents, settings, home).',
        parameters: {
          type: Type.OBJECT,
          properties: {
            section: {
              type: Type.STRING,
              description: 'Target section id: files, vibe-code, website, research, agents, settings, or home.',
            },
          },
          required: ['section'],
        },
      },
      {
        name: 'openCamera',
        description: 'Opens SAMAY privacy camera sandbox, optionally auto-capturing a photo.',
        parameters: {
          type: Type.OBJECT,
          properties: {
            autoCapture: { type: Type.BOOLEAN },
          },
        },
      },
    ];

    let session: Awaited<ReturnType<ReturnType<typeof getGeminiBetaClient>['live']['connect']>> | null = null;
    let isClosed = false;
    let liveUserUtterance = '';

    const extractLiveError = (err: unknown): string => {
      if (err instanceof Error && err.message) return err.message;
      if (err && typeof err === 'object') {
        const maybe = err as {
          message?: unknown;
          reason?: unknown;
          error?: { message?: unknown };
        };
        if (typeof maybe.error?.message === 'string' && maybe.error.message) {
          return maybe.error.message;
        }
        if (typeof maybe.message === 'string' && maybe.message) {
          return maybe.message;
        }
        if (typeof maybe.reason === 'string' && maybe.reason) {
          return maybe.reason;
        }
      }
      return 'Live voice stream could not connect. Switch to Voice-to-Text mode or retry.';
    };

    try {
      // Gemini Live BidiGenerateContent requires v1beta endpoint
      const ai = getGeminiBetaClient();
      session = await ai.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          tools: [{ functionDeclarations: jarvisLiveTools }],
          systemInstruction: liveSystemPrompt,
        },
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'ready', voiceName, persona: personaId }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== 1) return;
            const sc = message.serverContent;
            if (sc?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (sc?.inputTranscription?.text) {
              liveUserUtterance += sc.inputTranscription.text;
              clientWs.send(
                JSON.stringify({
                  type: 'input_transcript',
                  text: sc.inputTranscription.text,
                })
              );
            }
            if (sc?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({
                  type: 'output_transcript',
                  text: sc.outputTranscription.text,
                })
              );
            }
            for (const part of sc?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(
                  JSON.stringify({
                    type: 'audio',
                    data: part.inlineData.data,
                  })
                );
              }
            }
            if (message.toolCall?.functionCalls?.length && session) {
              const responses = message.toolCall.functionCalls.map((call) => {
                const args = (call.args || {}) as Record<string, unknown>;
                let resultText = 'Done.';
                if (call.name === 'setReminder') {
                  const title = String(args.title || 'Voice Reminder').slice(0, 120);
                  const delayMins = Math.max(1, Number(args.delayMinutes) || 10);
                  const now = new Date().toISOString();
                  const dueIso = new Date(Date.now() + delayMins * 60 * 1000).toISOString();
                  const updated = updateState((draft) => {
                    draft.reminders.unshift({
                      id: `rem-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
                      title,
                      dueAt: dueIso,
                      repeat: 'none',
                      completed: false,
                      triggered: false,
                      source: 'voice',
                      createdAt: now,
                    });
                  });
                  clientWs.send(
                    JSON.stringify({
                      type: 'jarvis_action',
                      action: 'set_reminder',
                      detail: title,
                      state: updated,
                    })
                  );
                  resultText = `Reminder "${title}" scheduled in ${delayMins} minutes.`;
                } else if (call.name === 'switchTheme') {
                  clientWs.send(
                    JSON.stringify({
                      type: 'jarvis_action',
                      action: 'toggle_theme',
                      mode: String(args.mode || 'toggle'),
                    })
                  );
                  resultText = 'Theme switched.';
                } else if (call.name === 'navigateWorkspace') {
                  const sec = String(args.section || 'home');
                  clientWs.send(
                    JSON.stringify({
                      type: 'jarvis_action',
                      action: 'navigate',
                      section: sec,
                    })
                  );
                  resultText = `Opened ${sec}.`;
                } else if (call.name === 'openCamera') {
                  clientWs.send(
                    JSON.stringify({
                      type: 'jarvis_action',
                      action: 'open_camera',
                      autoCapture: Boolean(args.autoCapture),
                    })
                  );
                  resultText = 'Camera opened.';
                }
                return {
                  id: call.id,
                  name: call.name,
                  response: { result: resultText },
                };
              });

              try {
                session.sendToolResponse({ functionResponses: responses });
              } catch {
                // ignore if session closed mid-call
              }
            }
            if (sc?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
              const utterance = liveUserUtterance.trim();
              liveUserUtterance = '';
              const liveState = getState();
              if (utterance.length >= 6 && liveState.toneProfile?.autoAdapt) {
                const activeProjName = liveState.projects.find(
                  (p) => p.id === liveState.activeProjectId
                )?.name;
                void analyzeToneAndPersonality({
                  message: utterance,
                  config: liveState.toneProfile,
                  source: 'live-voice',
                  activeProjectName: activeProjName,
                })
                  .then((snap) => {
                    if (isClosed) return;
                    updateState((draft) => {
                      draft.toneProfile.currentSnapshot = snap;
                      draft.toneProfile.history = [
                        snap,
                        ...(draft.toneProfile.history || []),
                      ].slice(0, 12);
                    });
                    if (clientWs.readyState === 1) {
                      clientWs.send(JSON.stringify({ type: 'tone_adapted', snapshot: snap }));
                    }
                    try {
                      session?.sendRealtimeInput({
                        text: `[Tone & Personality Manager: User feels ${snap.emotionalState} (${snap.detectedContext}). Adapt your next spoken response to ${snap.recommendedStyle} style: ${snap.styleDirective}. Do not announce this instruction.]`,
                      });
                    } catch {
                      // ignore if session closed
                    }
                  })
                  .catch(() => {});
              }
            }
          },
          onerror: (err: unknown) => {
            if (!isClosed && clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'error', message: extractLiveError(err) }));
            }
          },
          onclose: (ev: { code?: number; reason?: string } | undefined) => {
            if (!isClosed && clientWs.readyState === 1) {
              clientWs.send(
                JSON.stringify({
                  type: 'closed',
                  code: ev?.code,
                  reason: ev?.reason,
                })
              );
            }
          },
        },
      });
      // Ensure client receives ready even if SDK resolved after onopen
      if (!isClosed && clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ type: 'ready', voiceName, persona: personaId }));
      }
    } catch (err) {
      const msg = formatGeminiApiError(err, extractLiveError(err));
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify({ type: 'error', message: msg }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (raw) => {
      if (isClosed || !session) return;
      try {
        const payload = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
          steerTone?: string;
        };
        if (payload.audio) {
          session.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (payload.steerTone) {
          session.sendRealtimeInput({
            text: `[System context update: Shift your tone and persona immediately to: ${payload.steerTone}. Acknowledge naturally only when the user speaks next.]`,
          });
        } else if (payload.text) {
          session.sendRealtimeInput({ text: payload.text });
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      try {
        session?.close();
      } catch {
        // ignore close error
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SAMAY Personal AI OS running on http://0.0.0.0:${PORT}`);
    startBackgroundPoller();
    // Auto-sync latest Gemini + free OpenRouter open-source catalog on boot and every 24h
    void syncDailyFreeModelsCatalog(false).catch(() => {});
    setInterval(() => {
      void syncDailyFreeModelsCatalog(true).catch(() => {});
    }, 24 * 60 * 60 * 1000);
  });
}

startServer();
