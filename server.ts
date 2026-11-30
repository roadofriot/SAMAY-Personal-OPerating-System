import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import express from 'express';
import path from 'path';
import { Modality, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  AttachmentPayload,
  ChatMessage,
  FreeModelInfo,
  MemoryItem,
  MessagePollSource,
  MoodMode,
  PrivacyConsentSettings,
  ReminderItem,
  SandboxMessage,
  SkillItem,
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
  assembleSystemContext,
  executeAutomationJob,
  getGeminiClient,
  processHandsFreeVoiceCommand,
  runGroundedResearch,
  runHarnessOrchestration,
  runVibeCodingAgent,
  streamSamayChat,
  synthesizeVoiceSpeech,
  transcribeVoiceAudio,
} from './server/gemini.ts';
import {
  deletePollSourceToken,
  isValidEnvVarName,
  pollSingleSource,
  setPollSourceToken,
  startBackgroundPoller,
  triageMessageAndScheduleNotification,
  validatePublicPollUrl,
} from './server/poller.ts';
import { getState, recordOfflineSyncAck, updateState } from './server/store.ts';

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

      const result = await streamSamayChat({
        state: getState(),
        history: historyBefore,
        message: message.trim(),
        mood,
        attachments,
        forceSearch,
        onChunk: (chunkText) => {
          sendEvent('chunk', { text: chunkText });
        },
      });

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now()}`,
        role: 'assistant',
        content: result.fullText,
        createdAt: new Date().toISOString(),
        moodUsed: mood,
        routing: result.routing,
        citations: result.citations,
        activeSkillsUsed: result.activeSkillsUsed,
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
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: assistantMsg.createdAt,
          actor: 'SAMAY Brain',
          action: `Routed chat to ${result.routing.model} (${result.routing.category})`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: result.routing.reason,
        });
        draft.auditLogs = draft.auditLogs.slice(0, 60);
      });

      sendEvent('done', {
        conversationId: conv.id,
        assistantMessage: assistantMsg,
        retrievedMemories: result.retrievedMemories,
        state: updated,
      });
      res.end();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unexpected Gemini API error.';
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Orchestration failed.',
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Research synthesis failed.',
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Audio transcription failed.',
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Speech synthesis failed.',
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Automation execution failed.',
      });
    }
  });

  app.patch('/api/automations/:id', (req, res) => {
    const updated = updateState((draft) => {
      const job = draft.automations.find((j) => j.id === req.params.id);
      if (job && typeof req.body.enabled === 'boolean') {
        job.enabled = req.body.enabled;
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
    const updated = updateState((draft) => {
      draft.settings = {
        ...draft.settings,
        ...req.body,
        routingModels: {
          ...draft.settings.routingModels,
          ...(req.body?.routingModels || {}),
        },
        userProfile: {
          ...draft.settings.userProfile,
          ...(req.body?.userProfile || {}),
        },
      };
    });
    res.json({ state: updated });
  });

  // 12. Hands-Free MediaRecorder Voice-to-Text + Command Router
  app.post('/api/voice/handsfree', async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm',
        language,
        transcript: directTranscript,
        speakReply = true,
      } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        language?: string;
        transcript?: string;
        speakReply?: boolean;
      };

      const currentState = getState();
      const langHint = language || currentState.settings.voiceLanguage || 'Multilingual';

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

      const cmd = await processHandsFreeVoiceCommand({
        state: currentState,
        transcript: cleaned,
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
            actor: 'Hands-Free Voice',
            action: `Voice intent: ${cmd.intent}`,
            riskLevel: 'low',
            outcome: 'completed',
            detail: cleaned.slice(0, 120),
          });
          draft.auditLogs = draft.auditLogs.slice(0, 60);
        }
      });

      let replyAudioBase64: string | undefined;
      if (speakReply && cmd.spokenReply) {
        try {
          replyAudioBase64 = await synthesizeVoiceSpeech({
            text: cmd.spokenReply,
            voiceName: updated.settings.voiceName || 'Zephyr',
            mood: updated.settings.defaultMood || 'adaptive',
          });
        } catch {
          // Graceful fallback: return text reply even if TTS temporarily fails
        }
      }

      res.json({
        transcript: cleaned,
        intent: cmd.intent,
        spokenReply: cmd.spokenReply,
        autoCapturePhoto: Boolean(cmd.autoCapturePhoto),
        audioBase64: replyAudioBase64,
        audioMimeType: replyAudioBase64 ? 'audio/wav' : undefined,
        state: updated,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Hands-free voice processing failed.',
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Vibe coding agent failed.',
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

  // 14. Daily Free Models & App Update Checker (Strictly 100% Free Models Only)
  app.get('/api/updates/check', async (req, res) => {
    const force = req.query.force === '1';
    const current = getState();
    const lastCheckedMs = current.updateState.lastCheckedAt
      ? new Date(current.updateState.lastCheckedAt).getTime()
      : 0;
    const oneDayMs = 24 * 60 * 60 * 1000;

    if (!force && lastCheckedMs > 0 && Date.now() - lastCheckedMs < oneDayMs) {
      res.json({ updateState: current.updateState, state: current });
      return;
    }

    const now = new Date().toISOString();
    const coreFreeModels: FreeModelInfo[] = [
      {
        id: 'gemini-4-hydrogen',
        name: 'Gemini 4 Flash (Hydrogen)',
        provider: 'Gemini Free',
        contextLength: 1_048_576,
        capabilities: ['Coding', 'Reasoning', 'Vision', 'Search Grounding'],
        isFree: true,
        updatedAt: now,
      },
      {
        id: 'gemini-3.8-live',
        name: 'Gemini 3.8 Live Native Audio',
        provider: 'Gemini Free',
        contextLength: 131_072,
        capabilities: ['Real-Time Voice', 'Barge-In', 'Multilingual'],
        isFree: true,
        updatedAt: now,
      },
      {
        id: 'gemini-3.1-flash-lite',
        name: 'Gemini 3.1 Flash Lite',
        provider: 'Gemini Free',
        contextLength: 1_048_576,
        capabilities: ['Fast Chat', 'Voice Commands', 'Inbox Summary'],
        isFree: true,
        updatedAt: now,
      },
      {
        id: 'gemini-3.5-transcribe',
        name: 'Gemini 3.5 Transcribe',
        provider: 'Gemini Free',
        contextLength: 128_000,
        capabilities: ['Real-Time STT', 'English/Nepali/Hindi'],
        isFree: true,
        updatedAt: now,
      },
      {
        id: 'gemini-3.8-flash-lite-tts',
        name: 'Gemini 3.8 Flash Lite TTS',
        provider: 'Gemini Free',
        contextLength: 64_000,
        capabilities: ['Natural Speech', 'Mood Prosody'],
        isFree: true,
        updatedAt: now,
      },
    ];

    const openRouterFreeModels: FreeModelInfo[] = [];
    let liveSyncNote = 'Synced latest free Gemini + open-source catalog.';

    try {
      const resp = await fetch('https://openrouter.ai/api/v1/models', {
        signal: AbortSignal.timeout(4500),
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
          const p = Number(m.pricing?.prompt ?? 1);
          const c = Number(m.pricing?.completion ?? 1);
          return p === 0 && c === 0 && typeof m.id === 'string';
        });

        const preferredKeywords = [
          'coder',
          'qwen',
          'deepseek',
          'llama',
          'gemma',
          'mistral',
          'nemotron',
          'kimi',
          'glm',
          'opencode',
        ];
        strictFree.sort((a, b) => {
          const aScore = preferredKeywords.some((k) => a.id.toLowerCase().includes(k)) ? 1 : 0;
          const bScore = preferredKeywords.some((k) => b.id.toLowerCase().includes(k)) ? 1 : 0;
          if (bScore !== aScore) return bScore - aScore;
          return (b.context_length ?? 0) - (a.context_length ?? 0);
        });

        for (const m of strictFree.slice(0, 10)) {
          openRouterFreeModels.push({
            id: m.id,
            name: (m.name || m.id).replace(/\s*\(free\)\s*/i, '').trim(),
            provider: m.id.toLowerCase().includes('qwen') || m.id.toLowerCase().includes('coder')
              ? 'OpenCode Open-Source'
              : 'OpenRouter Free',
            contextLength: m.context_length || 65_536,
            capabilities: m.id.toLowerCase().includes('coder')
              ? ['Open-Source Coding', 'Agentic Refactor', '100% Free']
              : ['Open-Source Chat', 'Reasoning', '100% Free'],
            isFree: true,
            updatedAt: now,
          });
        }

        if (openRouterFreeModels.length > 0) {
          liveSyncNote = `Live-synced ${openRouterFreeModels.length} zero-cost OpenRouter/OpenCode models + ${coreFreeModels.length} free Gemini models (zero paid models).`;
        }
      }
    } catch {
      // Fallback curated 100% free open-source models if outbound registry times out
      openRouterFreeModels.push(
        {
          id: 'qwen/qwen3-coder:free',
          name: 'Qwen 3 Coder (OpenCode)',
          provider: 'OpenCode Open-Source',
          contextLength: 262_144,
          capabilities: ['Open-Source Coding', 'Multi-File Edits', '100% Free'],
          isFree: true,
          updatedAt: now,
        },
        {
          id: 'deepseek/deepseek-r1:free',
          name: 'DeepSeek R1 Open',
          provider: 'OpenRouter Free',
          contextLength: 163_840,
          capabilities: ['Deep Reasoning', 'Architecture', '100% Free'],
          isFree: true,
          updatedAt: now,
        },
        {
          id: 'meta-llama/llama-3.3-70b-instruct:free',
          name: 'Llama 3.3 70B Instruct',
          provider: 'OpenRouter Free',
          contextLength: 131_072,
          capabilities: ['General Coding', 'Fast Assistant', '100% Free'],
          isFree: true,
          updatedAt: now,
        }
      );
      liveSyncNote = 'Verified built-in free Gemini + open-source catalog (offline cache).';
    }

    const mergedModels = [...coreFreeModels, ...openRouterFreeModels];

    const updated = updateState((draft) => {
      draft.updateState = {
        appVersion: draft.updateState.appVersion || '2.4.0',
        latestAppVersion: '2.4.0',
        lastCheckedAt: now,
        updateAvailable: false,
        notes: liveSyncNote,
        freeModels: mergedModels,
      };
    });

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

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `You are SAMAY's private local inbox reader. Summarize the user's private sandbox emails and messages clearly in 3-5 concise spoken-friendly sentences, highlighting urgent actions or replies needed. Do not use raw markdown symbols.\n\n${digest}`,
      });

      const summary = response.text?.trim() || 'Checked your private sandbox inbox.';
      const updated = updateState((draft) => {
        for (const msg of draft.sandboxInbox) {
          msg.read = true;
        }
      });

      res.json({ summary, state: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to summarize sandbox inbox.',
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
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Camera capture analysis failed.',
      });
    }
  });

  // Vite middleware in dev; static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  // Create HTTP server so we can attach the real-time Gemini Live Voice WebSocket bridge
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    if (reqUrl.pathname === '/api/live-voice') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket, request: http.IncomingMessage) => {
    const reqUrl = new URL(request.url || '/', 'http://localhost');
    const state = getState();
    const voiceParam = (reqUrl.searchParams.get('voice') || state.settings.voiceName || 'Zephyr') as VoiceName;
    const moodParam = (reqUrl.searchParams.get('mood') || state.settings.defaultMood || 'adaptive') as MoodMode;
    const validVoices: VoiceName[] = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];
    const voiceName = validVoices.includes(voiceParam) ? voiceParam : 'Zephyr';

    const { systemInstruction } = assembleSystemContext(
      state,
      moodParam,
      'Live real-time voice conversation with the user.'
    );

    const liveSystemPrompt = `${systemInstruction}\n\nLIVE VOICE RULES: Speak naturally, warmly, and concisely like Jarvis or a trusted co-pilot. Keep spoken turns crisp (1-3 sentences unless asked to elaborate). Never read out raw markdown symbols or bullet characters.`;

    let session: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null = null;
    let isClosed = false;

    try {
      const ai = getGeminiClient();
      session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction: liveSystemPrompt,
        },
        callbacks: {
          onopen: () => {
            if (!isClosed && clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'ready', voiceName }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed || clientWs.readyState !== 1) return;
            const sc = message.serverContent;
            if (sc?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }
            if (sc?.inputTranscription?.text) {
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
            if (sc?.turnComplete) {
              clientWs.send(JSON.stringify({ type: 'turn_complete' }));
            }
          },
          onerror: (err: unknown) => {
            if (!isClosed && clientWs.readyState === 1) {
              const msg = err instanceof Error ? err.message : 'Live voice stream error.';
              clientWs.send(JSON.stringify({ type: 'error', message: msg }));
            }
          },
          onclose: () => {
            if (!isClosed && clientWs.readyState === 1) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
            }
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start Gemini Live Voice session.';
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
        };
        if (payload.audio) {
          session.sendRealtimeInput({
            audio: { data: payload.audio, mimeType: 'audio/pcm;rate=16000' },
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
  });
}

startServer();
