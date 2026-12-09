import { useEffect, useState } from 'react';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  AutomationJob,
  Conversation,
  MemoryItem,
  MemoryLayer,
  ProjectWorkspace,
  ReminderItem,
  SamayState,
} from '../../shared/types';

// Initialize shared Firebase app, Auth, and explicitly named Enterprise Firestore database
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || '(default)';
export const db = getFirestore(app, firestoreDatabaseId);
export const firebaseAuth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const user = firebaseAuth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid ?? null,
      email: user?.email ?? null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId ?? null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connection check mandated by Firestore SDK guidelines
let connectionChecked = false;
export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionChecked) return true;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: Firestore client is offline.');
      return false;
    }
    // Permission denied on /test/connection confirms live server reachability
    return true;
  }
}

void testFirestoreConnection();

// Blueprint-synchronized sanitization helpers
function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(raw: string | undefined | null, maxLen: number, fallback = ''): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  const val = trimmed.length > 0 ? trimmed : fallback;
  return val.slice(0, maxLen);
}

const VALID_THEMES = new Set(['light', 'dark']);
const VALID_AI_MODES = new Set(['cloud-first', 'hybrid', 'offline-only']);
const VALID_PROJECT_STATUS = new Set(['active', 'paused', 'completed']);
const VALID_MEMORY_LAYERS = new Set<MemoryLayer>([
  'working',
  'episodic',
  'semantic',
  'procedural',
  'project',
]);
const VALID_REPEATS = new Set(['none', 'daily', 'weekly']);
const VALID_REMINDER_SOURCES = new Set(['voice', 'manual', 'agent']);

export interface CloudSyncSnapshot {
  status: 'guest' | 'syncing' | 'synced' | 'offline' | 'error';
  userId: string | null;
  userEmail: string | null;
  lastSyncedAt: string | null;
  syncedCounts: {
    projects: number;
    memories: number;
    reminders: number;
    automations: number;
    conversations: number;
  };
  errorMessage: string | null;
}

type SyncListener = (snap: CloudSyncSnapshot) => void;
const syncListeners = new Set<SyncListener>();

let currentCloudSync: CloudSyncSnapshot = {
  status: 'guest',
  userId: null,
  userEmail: null,
  lastSyncedAt: null,
  syncedCounts: {
    projects: 0,
    memories: 0,
    reminders: 0,
    automations: 0,
    conversations: 0,
  },
  errorMessage: null,
};

function emitCloudSync(patch: Partial<CloudSyncSnapshot>) {
  currentCloudSync = { ...currentCloudSync, ...patch };
  syncListeners.forEach((fn) => fn(currentCloudSync));
}

export function getCloudSyncSnapshot(): CloudSyncSnapshot {
  return currentCloudSync;
}

export function useCloudSyncStatus(): CloudSyncSnapshot {
  const [snap, setSnap] = useState<CloudSyncSnapshot>(currentCloudSync);

  useEffect(() => {
    setSnap(currentCloudSync);
    const handler: SyncListener = (next) => setSnap(next);
    syncListeners.add(handler);
    return () => {
      syncListeners.delete(handler);
    };
  }, []);

  return snap;
}

// Upsert user root profile document first (Master Gate parent required by firestore.rules)
async function upsertUserProfileDoc(
  user: User,
  state: SamayState,
  onboardingCompleted: boolean,
  notificationsEnabled: boolean
): Promise<void> {
  const uid = sanitizeId(user.uid, 'user');
  const docPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const profileFields = {
    displayName: clampStr(
      state.settings.userProfile.name || user.displayName || 'SAMAY User',
      120,
      'SAMAY User'
    ),
    workingStyle: clampStr(state.settings.userProfile.workingStyle, 240),
    theme: VALID_THEMES.has(state.settings.theme) ? state.settings.theme : 'light',
    aiOperationMode: VALID_AI_MODES.has(state.settings.aiOperationMode)
      ? state.settings.aiOperationMode
      : 'cloud-first',
    voiceLanguage: clampStr(state.settings.voiceLanguage || 'Multilingual', 40),
    defaultMood: clampStr(state.settings.defaultMood || 'adaptive', 40),
    activeProjectId: clampStr(state.activeProjectId || '', 128),
    onboardingCompleted: Boolean(onboardingCompleted),
    notificationsEnabled: Boolean(notificationsEnabled),
    updatedAt: serverTimestamp(),
  };

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, profileFields);
    } else {
      await setDoc(ref, {
        uid,
        ...profileFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

async function upsertSubDoc(
  path: string,
  createPayload: Record<string, unknown>,
  updatePayload: Record<string, unknown>
): Promise<void> {
  const segments = path.split('/');
  const ref = doc(db, segments[0], segments[1], segments[2], segments[3]);
  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (exists) {
      await updateDoc(ref, { ...updatePayload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...createPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

const ONBOARDING_KEY = 'samay_onboarding_completed_v1';

export function isOnboardingCompletedLocally(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setOnboardingCompletedLocally(done: boolean): void {
  try {
    window.localStorage.setItem(ONBOARDING_KEY, done ? 'true' : 'false');
  } catch {
    // ignore
  }
}

// Compute lightweight fingerprint so no-op writes are skipped (Quota Efficiency)
function fingerprintState(state: SamayState): string {
  return JSON.stringify({
    p: state.projects.slice(0, 12).map((x) => [x.id, x.name, x.status, x.updatedAt]),
    m: state.memories.slice(0, 20).map((x) => [x.id, x.title, x.pinned, x.updatedAt]),
    r: state.reminders.slice(0, 20).map((x) => [x.id, x.title, x.completed, x.dueAt]),
    a: state.automations.slice(0, 12).map((x) => [x.id, x.name, x.enabled, x.lastRunAt]),
    c: state.conversations
      .slice(0, 10)
      .map((x) => [x.id, x.title, x.messages.length, x.updatedAt]),
    s: [
      state.settings.theme,
      state.settings.aiOperationMode,
      state.settings.userProfile.name,
      state.activeProjectId,
    ],
  });
}

let lastSyncedFingerprint = '';
let syncInFlight = false;

export async function syncSamayStateToCloud(
  state: SamayState,
  options?: { force?: boolean; notificationsEnabled?: boolean }
): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) {
    emitCloudSync({
      status: 'guest',
      userId: null,
      userEmail: null,
      errorMessage: null,
    });
    return false;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitCloudSync({
      status: 'offline',
      userId: user.uid,
      userEmail: user.email,
      errorMessage: 'Offline — changes are cached locally and will sync when back online.',
    });
    return false;
  }

  const nextFp = fingerprintState(state);
  if (!options?.force && nextFp === lastSyncedFingerprint) {
    return true;
  }
  if (syncInFlight) return false;
  syncInFlight = true;

  emitCloudSync({
    status: 'syncing',
    userId: user.uid,
    userEmail: user.email,
    errorMessage: null,
  });

  const uid = sanitizeId(user.uid, 'user');
  const onboardingDone = isOnboardingCompletedLocally();
  const notificationsEnabled =
    options?.notificationsEnabled ??
    (typeof Notification !== 'undefined' && Notification.permission === 'granted');

  try {
    // 1. Ensure parent user document exists first (Master Gate)
    await upsertUserProfileDoc(user, state, onboardingDone, notificationsEnabled);

    // 2. Sync bounded subsets in parallel (respects quota & 1MB doc ceiling)
    const projectsToSync = state.projects.slice(0, 12);
    const memoriesToSync = state.memories.slice(0, 20);
    const remindersToSync = (state.reminders ?? []).slice(0, 20);
    const automationsToSync = state.automations.slice(0, 12);
    const conversationsToSync = state.conversations.slice(0, 10);

    await Promise.all([
      ...projectsToSync.map((proj) => {
        const pid = sanitizeId(proj.id, 'proj');
        const fields = {
          name: clampStr(proj.name, 140, 'Untitled Project'),
          summary: clampStr(proj.summary, 1000),
          goal: clampStr(proj.goal, 600),
          status: VALID_PROJECT_STATUS.has(proj.status) ? proj.status : 'active',
          repoUrl: clampStr(proj.repoUrl, 300),
          tags: (proj.tags || [])
            .filter((t) => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 10)
            .map((t) => t.trim().slice(0, 48)),
        };
        return upsertSubDoc(
          `users/${uid}/projects/${pid}`,
          { ownerId: uid, ...fields },
          fields
        );
      }),

      ...memoriesToSync.map((mem) => {
        const mid = sanitizeId(mem.id, 'mem');
        const fields = {
          layer: VALID_MEMORY_LAYERS.has(mem.layer) ? mem.layer : 'semantic',
          title: clampStr(mem.title, 180, 'Memory'),
          content: clampStr(mem.content, 4000, 'Saved memory note'),
          source: clampStr(mem.source, 120, 'samay'),
          pinned: Boolean(mem.pinned),
          confidence:
            typeof mem.confidence === 'number'
              ? Math.max(0, Math.min(1, mem.confidence))
              : 0.9,
        };
        return upsertSubDoc(
          `users/${uid}/memories/${mid}`,
          { ownerId: uid, ...fields },
          fields
        );
      }),

      ...remindersToSync.map((rem) => {
        const rid = sanitizeId(rem.id, 'rem');
        const fields = {
          title: clampStr(rem.title, 200, 'Reminder'),
          dueAt: clampStr(rem.dueAt || new Date().toISOString(), 64),
          repeat: VALID_REPEATS.has(rem.repeat) ? rem.repeat : 'none',
          completed: Boolean(rem.completed),
          triggered: Boolean(rem.triggered),
        };
        const source = VALID_REMINDER_SOURCES.has(rem.source) ? rem.source : 'manual';
        return upsertSubDoc(
          `users/${uid}/reminders/${rid}`,
          { ownerId: uid, ...fields, source },
          fields
        );
      }),

      ...automationsToSync.map((job) => {
        const aid = sanitizeId(job.id, 'auto');
        const fields: Record<string, unknown> = {
          name: clampStr(job.name, 140, 'Scheduled Workflow'),
          schedule: clampStr(job.schedule, 80, 'Daily'),
          prompt: clampStr(job.prompt, 2000, 'Run workspace summary'),
          enabled: Boolean(job.enabled),
          lastRunAt: clampStr(job.lastRunAt, 64),
          lastOutput: clampStr(job.lastOutput, 8000),
        };
        if (typeof job.intervalMinutes === 'number' && Number.isFinite(job.intervalMinutes)) {
          fields.intervalMinutes = Math.max(1, Math.min(10080, Math.round(job.intervalMinutes)));
        }
        return upsertSubDoc(
          `users/${uid}/automations/${aid}`,
          { ownerId: uid, ...fields },
          fields
        );
      }),

      ...conversationsToSync.map((conv) => {
        const cid = sanitizeId(conv.id, 'conv');
        const boundedMessages = (conv.messages || []).slice(-25).map((m) => ({
          id: clampStr(m.id, 64, 'm'),
          role: m.role === 'user' ? 'user' : 'assistant',
          content: clampStr(m.content, 2000),
          createdAt: clampStr(m.createdAt || new Date().toISOString(), 64),
        }));
        const latestSnippet = clampStr(
          conv.messages?.[conv.messages.length - 1]?.content || '',
          600
        );
        const fields = {
          title: clampStr(conv.title, 180, 'Conversation'),
          projectId: clampStr(conv.projectId || '', 128),
          messageCount: Math.min(5000, conv.messages?.length ?? 0),
          latestSnippet,
          messages: boundedMessages,
        };
        return upsertSubDoc(
          `users/${uid}/conversations/${cid}`,
          { ownerId: uid, ...fields },
          fields
        );
      }),
    ]);

    lastSyncedFingerprint = nextFp;
    emitCloudSync({
      status: 'synced',
      userId: user.uid,
      userEmail: user.email,
      lastSyncedAt: new Date().toISOString(),
      syncedCounts: {
        projects: projectsToSync.length,
        memories: memoriesToSync.length,
        reminders: remindersToSync.length,
        automations: automationsToSync.length,
        conversations: conversationsToSync.length,
      },
      errorMessage: null,
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Cloud sync failed.';
    emitCloudSync({
      status: 'error',
      userId: user.uid,
      userEmail: user.email,
      errorMessage: message,
    });
    return false;
  } finally {
    syncInFlight = false;
  }
}

export async function hydrateSamayStateFromCloud(
  baseState: SamayState
): Promise<{ state: SamayState; hadCloudData: boolean }> {
  const user = firebaseAuth.currentUser;
  if (!user || !user.emailVerified) {
    return { state: baseState, hadCloudData: false };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitCloudSync({
      status: 'offline',
      userId: user.uid,
      userEmail: user.email,
    });
    return { state: baseState, hadCloudData: false };
  }

  const uid = sanitizeId(user.uid, 'user');
  emitCloudSync({
    status: 'syncing',
    userId: user.uid,
    userEmail: user.email,
    errorMessage: null,
  });

  try {
    const profileRef = doc(db, 'users', uid);
    let profileSnap;
    try {
      profileSnap = await getDoc(profileRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }

    if (!profileSnap.exists()) {
      // First time for this user: push their workspace baseline into their isolated Firestore space
      await syncSamayStateToCloud(baseState, { force: true });
      return { state: baseState, hadCloudData: false };
    }

    const profileData = profileSnap.data() as {
      displayName?: string;
      workingStyle?: string;
      theme?: 'light' | 'dark';
      aiOperationMode?: 'cloud-first' | 'hybrid' | 'offline-only';
      voiceLanguage?: string;
      onboardingCompleted?: boolean;
    };

    if (profileData.onboardingCompleted) {
      setOnboardingCompletedLocally(true);
    }

    const safeList = async (sub: string) => {
      const colPath = `users/${uid}/${sub}`;
      try {
        const q = query(
          collection(db, 'users', uid, sub),
          where('ownerId', '==', uid),
          limit(30)
        );
        return await getDocs(q);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, colPath);
      }
    };

    const [projSnap, memSnap, remSnap, autoSnap, convSnap] = await Promise.all([
      safeList('projects'),
      safeList('memories'),
      safeList('reminders'),
      safeList('automations'),
      safeList('conversations'),
    ]);

    const mergeById = <T extends { id: string }>(localItems: T[], cloudItems: T[]): T[] => {
      const map = new Map<string, T>();
      for (const item of localItems) map.set(item.id, item);
      for (const item of cloudItems) map.set(item.id, item);
      return Array.from(map.values());
    };

    const cloudProjects: ProjectWorkspace[] = projSnap.docs.map((d) => {
      const v = d.data();
      return {
        id: d.id,
        name: String(v.name || 'Project'),
        summary: String(v.summary || ''),
        goal: String(v.goal || ''),
        status: (v.status as ProjectWorkspace['status']) || 'active',
        repoUrl: v.repoUrl ? String(v.repoUrl) : undefined,
        tags: Array.isArray(v.tags) ? v.tags.map(String) : [],
        updatedAt: new Date().toISOString(),
      };
    });

    const cloudMemories: MemoryItem[] = memSnap.docs.map((d) => {
      const v = d.data();
      return {
        id: d.id,
        layer: (v.layer as MemoryLayer) || 'semantic',
        title: String(v.title || 'Memory'),
        content: String(v.content || ''),
        source: String(v.source || 'cloud'),
        confidence: typeof v.confidence === 'number' ? v.confidence : 0.9,
        pinned: Boolean(v.pinned),
        updatedAt: new Date().toISOString(),
      };
    });

    const cloudReminders: ReminderItem[] = remSnap.docs.map((d) => {
      const v = d.data();
      return {
        id: d.id,
        title: String(v.title || 'Reminder'),
        dueAt: String(v.dueAt || new Date().toISOString()),
        repeat: (v.repeat as ReminderItem['repeat']) || 'none',
        completed: Boolean(v.completed),
        triggered: Boolean(v.triggered),
        source: v.source === 'voice' ? 'voice' : 'manual',
        createdAt: new Date().toISOString(),
      };
    });

    const cloudAutomations: AutomationJob[] = autoSnap.docs.map((d) => {
      const v = d.data();
      const existingLocal = baseState.automations.find((a) => a.id === d.id);
      return {
        id: d.id,
        name: String(v.name || existingLocal?.name || 'Workflow'),
        schedule: String(v.schedule || existingLocal?.schedule || 'Daily'),
        intervalMinutes:
          typeof v.intervalMinutes === 'number'
            ? v.intervalMinutes
            : existingLocal?.intervalMinutes,
        triggerType: existingLocal?.triggerType || 'schedule',
        agentId: existingLocal?.agentId || 'agent-research',
        prompt: String(v.prompt || existingLocal?.prompt || ''),
        enabled: Boolean(v.enabled),
        lastRunAt: v.lastRunAt ? String(v.lastRunAt) : existingLocal?.lastRunAt,
        lastOutput: v.lastOutput ? String(v.lastOutput) : existingLocal?.lastOutput,
        lastStatus: existingLocal?.lastStatus || 'idle',
        citations: existingLocal?.citations,
      };
    });

    const cloudConversations: Conversation[] = convSnap.docs.map((d) => {
      const v = d.data();
      const existingLocal = baseState.conversations.find((c) => c.id === d.id);
      const msgs = Array.isArray(v.messages)
        ? (v.messages as Array<{
            id?: string;
            role?: string;
            content?: string;
            createdAt?: string;
          }>).map((m, idx) => ({
            id: m.id || `${d.id}-m-${idx}`,
            role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
            content: String(m.content || ''),
            createdAt: String(m.createdAt || new Date().toISOString()),
          }))
        : existingLocal?.messages || [];
      return {
        id: d.id,
        title: String(v.title || existingLocal?.title || 'Conversation'),
        projectId: v.projectId ? String(v.projectId) : existingLocal?.projectId ?? null,
        updatedAt: existingLocal?.updatedAt || new Date().toISOString(),
        messages: existingLocal && existingLocal.messages.length > msgs.length
          ? existingLocal.messages
          : msgs,
      };
    });

    const merged: SamayState = {
      ...baseState,
      projects: mergeById(baseState.projects, cloudProjects),
      memories: mergeById(baseState.memories, cloudMemories),
      reminders: mergeById(baseState.reminders ?? [], cloudReminders),
      automations: mergeById(baseState.automations, cloudAutomations),
      conversations: mergeById(baseState.conversations, cloudConversations),
      settings: {
        ...baseState.settings,
        theme:
          profileData.theme === 'light' || profileData.theme === 'dark'
            ? profileData.theme
            : baseState.settings.theme,
        aiOperationMode:
          profileData.aiOperationMode || baseState.settings.aiOperationMode,
        voiceLanguage:
          profileData.voiceLanguage === 'English' ||
          profileData.voiceLanguage === 'Nepali' ||
          profileData.voiceLanguage === 'Hindi' ||
          profileData.voiceLanguage === 'Multilingual'
            ? profileData.voiceLanguage
            : baseState.settings.voiceLanguage,
        userProfile: {
          ...baseState.settings.userProfile,
          name: profileData.displayName || baseState.settings.userProfile.name,
          workingStyle:
            profileData.workingStyle || baseState.settings.userProfile.workingStyle,
        },
      },
    };

    lastSyncedFingerprint = fingerprintState(merged);
    emitCloudSync({
      status: 'synced',
      userId: user.uid,
      userEmail: user.email,
      lastSyncedAt: new Date().toISOString(),
      syncedCounts: {
        projects: cloudProjects.length,
        memories: cloudMemories.length,
        reminders: cloudReminders.length,
        automations: cloudAutomations.length,
        conversations: cloudConversations.length,
      },
      errorMessage: null,
    });

    return { state: merged, hadCloudData: true };
  } catch (error) {
    emitCloudSync({
      status: 'error',
      userId: user.uid,
      userEmail: user.email,
      errorMessage: error instanceof Error ? error.message : 'Unable to hydrate cloud data.',
    });
    return { state: baseState, hadCloudData: false };
  }
}

export function subscribeAuthForCloudSync(onUserReady: (user: User | null) => void): () => void {
  return onAuthStateChanged(firebaseAuth, (user) => {
    if (!user) {
      lastSyncedFingerprint = '';
      emitCloudSync({
        status: 'guest',
        userId: null,
        userEmail: null,
        errorMessage: null,
      });
    }
    onUserReady(user);
  });
}

export function exportWorkspaceJsonBackup(state: SamayState): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'SAMAY Personal AI OS',
    version: state.updateState?.appVersion || '2.0.0',
    state,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `samay-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
