import { useEffect, useState } from 'react';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { WorkspaceNode } from '../../shared/types';

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
];

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

function buildProvider(readOnlyOnly = false): GoogleAuthProvider {
  const p = new GoogleAuthProvider();
  if (readOnlyOnly) {
    p.addScope('https://www.googleapis.com/auth/drive.readonly');
  } else {
    for (const scope of GOOGLE_DRIVE_SCOPES) {
      p.addScope(scope);
    }
  }
  p.setCustomParameters({ prompt: 'select_account' });
  return p;
}

// Strict in-memory token caching only (never localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedScopeMode: 'readonly' | 'full' | null = null;

export interface GoogleAccountSnapshot {
  user: User | null;
  connected: boolean;
  hasDriveToken: boolean;
  scopeMode: 'readonly' | 'full' | null;
  loading: boolean;
}

type Listener = (snap: GoogleAccountSnapshot) => void;
const listeners = new Set<Listener>();
let authInitialized = false;
let currentSnapshot: GoogleAccountSnapshot = {
  user: auth.currentUser,
  connected: Boolean(auth.currentUser && cachedAccessToken),
  hasDriveToken: Boolean(cachedAccessToken),
  scopeMode: cachedScopeMode,
  loading: true,
};

function notifyListeners(next: GoogleAccountSnapshot) {
  currentSnapshot = next;
  listeners.forEach((fn) => fn(next));
}

function ensureAuthWatcher() {
  if (authInitialized) return;
  authInitialized = true;
  onAuthStateChanged(auth, (user) => {
    if (user) {
      if (!cachedAccessToken && !isSigningIn) {
        cachedAccessToken = null;
        cachedScopeMode = null;
      }
      notifyListeners({
        user,
        connected: Boolean(cachedAccessToken),
        hasDriveToken: Boolean(cachedAccessToken),
        scopeMode: cachedScopeMode,
        loading: false,
      });
    } else {
      cachedAccessToken = null;
      cachedScopeMode = null;
      notifyListeners({
        user: null,
        connected: false,
        hasDriveToken: false,
        scopeMode: null,
        loading: false,
      });
    }
  });
}

export function useGoogleAccount(): GoogleAccountSnapshot {
  const [snap, setSnap] = useState<GoogleAccountSnapshot>(currentSnapshot);

  useEffect(() => {
    ensureAuthWatcher();
    setSnap(currentSnapshot);
    const handler: Listener = (next) => setSnap(next);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  return snap;
}

export interface GoogleDriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  iconLink?: string;
  thumbnailLink?: string;
  ownedByMe?: boolean;
}

export function initGoogleDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: (user: User | null) => void
): () => void {
  ensureAuthWatcher();
  const handler: Listener = (snap) => {
    if (snap.user && cachedAccessToken) {
      onAuthSuccess?.(snap.user, cachedAccessToken);
    } else {
      onAuthFailure?.(snap.user);
    }
  };
  listeners.add(handler);
  if (!currentSnapshot.loading) {
    handler(currentSnapshot);
  }
  return () => {
    listeners.delete(handler);
  };
}

/**
 * Direct Google Login (basic profile + email via Firebase Auth) WITHOUT requesting
 * restricted Google Drive scopes — avoids the "Google hasn't verified this app" warning
 * when users simply want to sign in with their Google Account.
 */
export async function signInWithGoogleAccount(): Promise<{ user: User }> {
  ensureAuthWatcher();
  try {
    isSigningIn = true;
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, provider);
    notifyListeners({
      user: result.user,
      connected: Boolean(cachedAccessToken),
      hasDriveToken: Boolean(cachedAccessToken),
      scopeMode: cachedScopeMode,
      loading: false,
    });
    return { user: result.user };
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithGoogleDrive(options?: { readOnlyOnly?: boolean }): Promise<{
  user: User;
  accessToken: string;
}> {
  ensureAuthWatcher();
  const readOnlyOnly = Boolean(options?.readOnlyOnly);
  try {
    isSigningIn = true;
    const provider = buildProvider(readOnlyOnly);
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain a Google access token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    cachedScopeMode = readOnlyOnly ? 'readonly' : 'full';
    notifyListeners({
      user: result.user,
      connected: true,
      hasDriveToken: true,
      scopeMode: cachedScopeMode,
      loading: false,
    });
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function getGoogleDriveCurrentUser(): User | null {
  return auth.currentUser;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  cachedScopeMode = null;
  await auth.signOut();
  notifyListeners({
    user: null,
    connected: false,
    hasDriveToken: false,
    scopeMode: null,
    loading: false,
  });
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = cachedAccessToken;
  if (!token) {
    throw new Error('AUTH_REQUIRED');
  }

  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(url, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    cachedAccessToken = null;
    cachedScopeMode = null;
    notifyListeners({
      user: auth.currentUser,
      connected: false,
      hasDriveToken: false,
      scopeMode: null,
      loading: false,
    });
    throw new Error('AUTH_REQUIRED');
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    let message = `Google Drive request failed (${response.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
    } catch {
      if (errText) message = errText.slice(0, 200);
    }
    throw new Error(message);
  }

  return response;
}

export async function listGoogleDriveFiles(params: {
  query?: string;
  filter?: 'all' | 'docs' | 'code' | 'media';
  pageSize?: number;
}): Promise<GoogleDriveFile[]> {
  const clauses: string[] = ['trashed = false'];
  const q = params.query?.trim();
  if (q) {
    const safeQ = q.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    clauses.push(`name contains '${safeQ}'`);
  }

  if (params.filter === 'docs') {
    clauses.push(
      "(mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.google-apps.presentation' or mimeType = 'application/pdf' or mimeType = 'text/markdown')"
    );
  } else if (params.filter === 'code') {
    clauses.push(
      "(mimeType contains 'text/' or mimeType = 'application/json' or mimeType = 'application/javascript' or mimeType = 'application/typescript')"
    );
  } else if (params.filter === 'media') {
    clauses.push("(mimeType contains 'image/' or mimeType = 'application/pdf')");
  }

  const searchParams = new URLSearchParams({
    q: clauses.join(' and '),
    pageSize: String(params.pageSize ?? 30),
    orderBy: 'modifiedTime desc',
    fields:
      'files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink,thumbnailLink,ownedByMe)',
  });

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${searchParams.toString()}`
  );
  const data = (await res.json()) as { files?: GoogleDriveFile[] };
  return data.files ?? [];
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode file data'));
    reader.readAsDataURL(blob);
  });
}

export async function importGoogleDriveFile(file: GoogleDriveFile): Promise<{
  name: string;
  mimeType: string;
  content?: string;
  dataUrl?: string;
  sizeBytes: number;
}> {
  if (file.mimeType === 'application/vnd.google-apps.folder') {
    throw new Error('Folders cannot be imported directly—select a file inside Google Drive.');
  }

  if (file.mimeType.startsWith('application/vnd.google-apps.')) {
    let exportMime = 'text/plain';
    let ext = '.txt';
    if (file.mimeType === 'application/vnd.google-apps.spreadsheet') {
      exportMime = 'text/csv';
      ext = '.csv';
    } else if (file.mimeType === 'application/vnd.google-apps.presentation') {
      exportMime = 'text/plain';
      ext = '.txt';
    } else if (file.mimeType === 'application/vnd.google-apps.document') {
      exportMime = 'text/plain';
      ext = '.md';
    }

    const res = await driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        file.id
      )}/export?mimeType=${encodeURIComponent(exportMime)}`
    );
    const text = await res.text();
    const safeName = file.name.endsWith(ext) ? file.name : `${file.name}${ext}`;
    return {
      name: safeName,
      mimeType: exportMime === 'text/plain' && ext === '.md' ? 'text/markdown' : exportMime,
      content: text,
      sizeBytes: new Blob([text]).size,
    };
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`
  );
  const blob = await res.blob();

  if (blob.size > 8 * 1024 * 1024) {
    throw new Error(`"${file.name}" exceeds SAMAY's 8 MB workspace import limit.`);
  }

  const isBinary =
    file.mimeType.startsWith('image/') ||
    file.mimeType === 'application/pdf' ||
    /\.pdf$/i.test(file.name);

  if (isBinary) {
    const dataUrl = await blobToDataUrl(blob);
    return {
      name: file.name,
      mimeType: file.mimeType || 'application/octet-stream',
      dataUrl,
      sizeBytes: blob.size,
    };
  }

  const content = await blob.text();
  return {
    name: file.name,
    mimeType: file.mimeType || 'text/plain',
    content,
    sizeBytes: blob.size,
  };
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+)/);
  const mime = mimeMatch?.[1] || fallbackMime;
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function uploadWorkspaceNodeToGoogleDrive(
  node: WorkspaceNode
): Promise<GoogleDriveFile> {
  const mimeType = node.mimeType || 'text/plain';
  const fileBlob = node.dataUrl
    ? dataUrlToBlob(node.dataUrl, mimeType)
    : new Blob([node.content ?? ''], { type: mimeType });

  const metadata = {
    name: node.name,
    mimeType,
    description: 'Saved from SAMAY Personal AI OS Workspace',
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', fileBlob, node.name);

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,iconLink,ownedByMe',
    {
      method: 'POST',
      body: form,
    }
  );
  return (await res.json()) as GoogleDriveFile;
}

export async function deleteGoogleDriveFile(fileId: string): Promise<void> {
  await driveFetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
}
