import crypto from 'crypto';
import dns from 'dns/promises';
import net from 'net';
import type { MessagePollSource, SandboxMessage, ScheduledNotification } from '../shared/types.ts';
import { analyzeIncomingMessageUrgency } from './gemini.ts';
import { getState, updateState } from './store.ts';

// Ephemeral in-memory token store for user-provided API endpoints (never written to disk or echoed to client)
const sessionPollTokens = new Map<string, string>();

const BLOCKED_ENV_NAMES = new Set([
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GITHUB_CLIENT_SECRET',
  'GITHUB_CLIENT_ID',
  'DATABASE_URL',
  'POSTGRES_URL',
  'FIREBASE_PRIVATE_KEY',
]);

export function setPollSourceToken(sourceId: string, token?: string): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (clean) {
    sessionPollTokens.set(sourceId, clean);
  } else {
    sessionPollTokens.delete(sourceId);
  }
}

export function deletePollSourceToken(sourceId: string): void {
  sessionPollTokens.delete(sourceId);
}

export function isValidEnvVarName(name?: string): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(trimmed)) return false;
  if (BLOCKED_ENV_NAMES.has(trimmed)) return false;
  return true;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (net.isIPv4(lower)) {
    return isPrivateOrReservedIpv4(lower);
  }
  if (net.isIPv6(lower)) {
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
    if (
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb')
    ) {
      return true; // link-local fe80::/10
    }
    const mappedV4 = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mappedV4) {
      return isPrivateOrReservedIpv4(mappedV4[1]);
    }
    return false;
  }
  return true;
}

export async function validatePublicPollUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Please provide a valid HTTPS API endpoint URL.' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS API endpoints are permitted for secure background polling.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Do not embed credentials inside the URL. Use the Auth Header field instead.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: 'Local or private network addresses cannot be polled.' };
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { ok: false, error: 'Private, loopback, or metadata IP addresses are blocked.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { ok: false, error: 'Unable to resolve API hostname.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: 'Endpoint resolves to a private or restricted IP address.' };
      }
    }
  } catch {
    return { ok: false, error: 'Could not verify endpoint DNS address.' };
  }

  return { ok: true, url: parsed };
}

interface NormalizedIncomingItem {
  externalId: string;
  sender: string;
  subject: string;
  body: string;
  receivedAt: string;
}

function normalizeExternalItems(
  payload: unknown,
  source: MessagePollSource
): NormalizedIncomingItem[] {
  let rawList: unknown[] = [];
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const candidate =
      obj.messages ?? obj.emails ?? obj.items ?? obj.data ?? obj.entries ?? obj.results;
    if (Array.isArray(candidate)) {
      rawList = candidate;
    } else if (obj.body || obj.text || obj.subject || obj.message || obj.title) {
      rawList = [obj];
    }
  }

  const normalized: NormalizedIncomingItem[] = [];
  for (const entry of rawList.slice(0, 8)) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const senderRaw =
      item.sender ??
      item.from ??
      item.author ??
      item.email ??
      item.user ??
      source.name;
    const subjectRaw =
      item.subject ??
      item.title ??
      item.topic ??
      item.name ??
      `${source.channel === 'email' ? 'Email' : 'Message'} from ${String(senderRaw)}`;
    const bodyRaw =
      item.body ??
      item.text ??
      item.message ??
      item.snippet ??
      item.content ??
      item.description ??
      '';

    const sender = String(senderRaw ?? source.name).trim().slice(0, 100);
    const subject = String(subjectRaw ?? 'Incoming Update').trim().slice(0, 160);
    const body = String(bodyRaw ?? '').trim().slice(0, 3000);
    if (!body && !subject) continue;

    const rawId = item.id ?? item.messageId ?? item.uid ?? item.guid;
    const fingerprint = crypto
      .createHash('sha256')
      .update(`${source.id}|${sender}|${subject}|${body.slice(0, 240)}`)
      .digest('hex')
      .slice(0, 16);
    const externalId = rawId ? `${source.id}:${String(rawId).slice(0, 80)}` : `${source.id}:${fingerprint}`;

    const rawDate = item.receivedAt ?? item.date ?? item.createdAt ?? item.timestamp;
    let receivedAt = new Date().toISOString();
    if (typeof rawDate === 'string' || typeof rawDate === 'number') {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) receivedAt = parsed.toISOString();
    }

    normalized.push({
      externalId,
      sender: sender || source.name,
      subject: subject || 'Incoming Message',
      body: body || subject,
      receivedAt,
    });
  }

  return normalized;
}

export async function triageMessageAndScheduleNotification(
  message: SandboxMessage
): Promise<{
  analyzedMessage: SandboxMessage;
  notification: ScheduledNotification;
}> {
  const analysis = await analyzeIncomingMessageUrgency({
    channel: message.channel,
    sender: message.sender,
    subject: message.subject,
    body: message.body,
  });

  const now = new Date();
  const scheduledFor = new Date(now.getTime() + analysis.notifyDelayMinutes * 60 * 1000).toISOString();

  const analyzedMessage: SandboxMessage = {
    ...message,
    aiSummary: analysis.summary,
    urgency: analysis.urgency,
    urgencyScore: analysis.score,
    urgencyReason: analysis.reason,
  };

  const notification: ScheduledNotification = {
    id: `notif-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    title: `${analysis.urgency.toUpperCase()} · ${message.sender}`,
    body: analysis.summary || message.subject,
    urgency: analysis.urgency,
    sourceChannel: message.channel,
    sourceMessageId: message.id,
    scheduledFor,
    delivered: false,
    dismissed: false,
    rationale: analysis.reason,
    createdAt: now.toISOString(),
  };

  return { analyzedMessage, notification };
}

export async function pollSingleSource(sourceId: string): Promise<{
  importedCount: number;
  scheduledCount: number;
  error?: string;
}> {
  const current = getState();
  const source = current.pollSources.find((s) => s.id === sourceId);
  if (!source) {
    return { importedCount: 0, scheduledCount: 0, error: 'Poll source not found.' };
  }

  const nowIso = new Date().toISOString();
  const check = await validatePublicPollUrl(source.endpointUrl);
  if (!check.ok) {
    updateState((draft) => {
      const target = draft.pollSources.find((s) => s.id === sourceId);
      if (target) {
        target.lastPolledAt = nowIso;
        target.lastStatus = 'error';
        target.lastError = check.error;
      }
    });
    return { importedCount: 0, scheduledCount: 0, error: check.error };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'SAMAY-Background-Poller/2.4',
  };

  let token = sessionPollTokens.get(source.id);
  if (!token && source.authEnvVar && isValidEnvVarName(source.authEnvVar)) {
    token = process.env[source.authEnvVar]?.trim();
  }
  if (token) {
    const headerName =
      source.authHeaderName && /^[A-Za-z0-9-]{2,48}$/.test(source.authHeaderName.trim())
        ? source.authHeaderName.trim()
        : 'Authorization';
    headers[headerName] =
      headerName.toLowerCase() === 'authorization' && !/^(Bearer|Basic|Token)\s+/i.test(token)
        ? `Bearer ${token}`
        : token;
  }

  try {
    const resp = await fetch(check.url.toString(), {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(6500),
    });

    if (!resp.ok) {
      throw new Error(`Endpoint returned HTTP ${resp.status}`);
    }

    const rawText = await resp.text();
    if (rawText.length > 524_288) {
      throw new Error('API response exceeded 512 KB safety limit.');
    }

    const parsedJson = JSON.parse(rawText) as unknown;
    const incoming = normalizeExternalItems(parsedJson, source);

    const existingExternalIds = new Set(
      getState()
        .sandboxInbox.map((m) => m.externalId)
        .filter((x): x is string => Boolean(x))
    );

    const freshItems = incoming.filter((item) => !existingExternalIds.has(item.externalId)).slice(0, 5);

    const analyzedMessages: SandboxMessage[] = [];
    const newNotifications: ScheduledNotification[] = [];

    for (const item of freshItems) {
      const baseMsg: SandboxMessage = {
        id: `smsg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        channel: source.channel,
        sender: item.sender,
        subject: item.subject,
        body: item.body,
        receivedAt: item.receivedAt,
        read: false,
        externalId: item.externalId,
        sourceName: source.name,
      };
      const { analyzedMessage, notification } = await triageMessageAndScheduleNotification(baseMsg);
      analyzedMessages.push(analyzedMessage);
      newNotifications.push(notification);
    }

    updateState((draft) => {
      const target = draft.pollSources.find((s) => s.id === sourceId);
      if (target) {
        target.lastPolledAt = nowIso;
        target.lastStatus = 'ok';
        target.lastError = undefined;
        target.itemsImportedCount = (target.itemsImportedCount || 0) + analyzedMessages.length;
      }

      if (analyzedMessages.length > 0) {
        draft.sandboxInbox.unshift(...analyzedMessages);
        draft.sandboxInbox = draft.sandboxInbox.slice(0, 60);
      }

      if (newNotifications.length > 0) {
        draft.notifications.unshift(...newNotifications);
        draft.notifications = draft.notifications.slice(0, 40);
      }

      if (draft.privacyConsent.allowActivityLog && analyzedMessages.length > 0) {
        draft.auditLogs.unshift({
          id: `audit-${Date.now()}`,
          timestamp: nowIso,
          actor: 'Background Poller',
          action: `Polled ${source.name}: ${analyzedMessages.length} new item(s)`,
          riskLevel: 'low',
          outcome: 'completed',
          detail: `Urgency triage scheduled ${newNotifications.length} SAMAY notification(s).`,
        });
        draft.auditLogs = draft.auditLogs.slice(0, 60);
      }
    });

    return {
      importedCount: analyzedMessages.length,
      scheduledCount: newNotifications.length,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Polling request failed.';
    updateState((draft) => {
      const target = draft.pollSources.find((s) => s.id === sourceId);
      if (target) {
        target.lastPolledAt = nowIso;
        target.lastStatus = 'error';
        target.lastError = errMsg.slice(0, 180);
      }
    });
    return { importedCount: 0, scheduledCount: 0, error: errMsg };
  }
}

let pollerTickBusy = false;
let pollerStarted = false;

export function startBackgroundPoller(): void {
  if (pollerStarted) return;
  pollerStarted = true;

  setInterval(async () => {
    if (pollerTickBusy) return;
    const state = getState();
    if (!state.pollingEnabled || !state.privacyConsent.allowInboxAnalysis) return;
    const now = Date.now();
    const dueSources = state.pollSources.filter((src) => {
      if (!src.enabled) return false;
      const lastMs = src.lastPolledAt ? new Date(src.lastPolledAt).getTime() : 0;
      const intervalMs = Math.max(30, src.intervalSeconds || 60) * 1000;
      return now - lastMs >= intervalMs;
    });

    if (dueSources.length === 0) return;
    pollerTickBusy = true;
    try {
      for (const src of dueSources) {
        await pollSingleSource(src.id);
      }
    } finally {
      pollerTickBusy = false;
    }
  }, 15_000);
}
