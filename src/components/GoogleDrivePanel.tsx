import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  CloudUpload,
  Download,
  ExternalLink,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { SamayState, WorkspaceNode } from '../../shared/types';
import { samayApi } from '../lib/api';
import {
  deleteGoogleDriveFile,
  type GoogleDriveFile,
  importGoogleDriveFile,
  initGoogleDriveAuth,
  listGoogleDriveFiles,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  uploadWorkspaceNodeToGoogleDrive,
} from '../lib/googleDrive';
import { formatBytes } from './FilePreviewPanel';

interface GoogleDrivePanelProps {
  state: SamayState;
  currentFolderId: string | null;
  onStateChange: (next: SamayState) => void;
  onImportedFile: (node: WorkspaceNode) => void;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

type PendingConfirmation =
  | {
      kind: 'upload';
      node: WorkspaceNode;
    }
  | {
      kind: 'delete';
      file: GoogleDriveFile;
    };

function getDriveFileIcon(mimeType: string) {
  if (mimeType === 'application/vnd.google-apps.folder') return Folder;
  if (mimeType.startsWith('image/')) return ImageIcon;
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return FileSpreadsheet;
  if (
    mimeType.includes('javascript') ||
    mimeType.includes('typescript') ||
    mimeType === 'application/json'
  ) {
    return FileCode2;
  }
  return FileText;
}

export function GoogleDrivePanel({
  state,
  currentFolderId,
  onStateChange,
  onImportedFile,
  onNotify,
}: GoogleDrivePanelProps) {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [driveFiles, setDriveFiles] = useState<GoogleDriveFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'docs' | 'code' | 'media'>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);

  // Save SAMAY Workspace file -> Google Drive picker
  const [showExportPicker, setShowExportPicker] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [executingConfirm, setExecutingConfirm] = useState(false);

  const workspaceFiles = (state.files || []).filter((f) => f.kind === 'file');

  const fetchFiles = useCallback(
    async (searchText = query, activeFilter = filter) => {
      setLoadingFiles(true);
      setErrorMsg(null);
      try {
        const list = await listGoogleDriveFiles({
          query: searchText,
          filter: activeFilter,
          pageSize: 30,
        });
        setDriveFiles(list);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load Google Drive files.';
        if (msg === 'AUTH_REQUIRED') {
          setNeedsAuth(true);
          setDriveFiles([]);
        } else {
          setErrorMsg(msg);
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [query, filter]
  );

  useEffect(() => {
    return initGoogleDriveAuth(
      (authedUser) => {
        setUser(authedUser);
        setNeedsAuth(false);
        void fetchFiles();
      },
      (maybeUser) => {
        setUser(maybeUser);
        setNeedsAuth(true);
      }
    );
  }, [fetchFiles]);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setErrorMsg(null);
    try {
      const result = await signInWithGoogleDrive();
      setUser(result.user);
      setNeedsAuth(false);
      await fetchFiles('', filter);
      onNotify('ok', `Connected Google Drive as ${result.user.email || result.user.displayName}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setNeedsAuth(true);
    setDriveFiles([]);
    onNotify('ok', 'Signed out of Google Drive.');
  };

  const handleImport = async (file: GoogleDriveFile) => {
    setBusyFileId(file.id);
    setErrorMsg(null);
    try {
      const imported = await importGoogleDriveFile(file);
      const { node, state: next } = await samayApi.createFileNode({
        parentId: currentFolderId,
        name: imported.name,
        kind: 'file',
        mimeType: imported.mimeType,
        content: imported.content,
        dataUrl: imported.dataUrl,
        sizeBytes: imported.sizeBytes,
      });
      onStateChange(next);
      onImportedFile(node);
      onNotify('ok', `Imported "${node.name}" from Google Drive into your SAMAY workspace.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not import file from Google Drive.';
      if (msg === 'AUTH_REQUIRED') {
        setNeedsAuth(true);
      } else {
        setErrorMsg(msg);
        onNotify('err', msg);
      }
    } finally {
      setBusyFileId(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm) return;
    setExecutingConfirm(true);
    setErrorMsg(null);
    try {
      if (pendingConfirm.kind === 'upload') {
        const created = await uploadWorkspaceNodeToGoogleDrive(pendingConfirm.node);
        onNotify('ok', `Saved "${created.name}" to your Google Drive.`);
        setShowExportPicker(false);
        await fetchFiles(query, filter);
      } else if (pendingConfirm.kind === 'delete') {
        await deleteGoogleDriveFile(pendingConfirm.file.id);
        setDriveFiles((prev) => prev.filter((f) => f.id !== pendingConfirm.file.id));
        onNotify('ok', `Deleted "${pendingConfirm.file.name}" from Google Drive.`);
      }
      setPendingConfirm(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive operation failed.';
      if (msg === 'AUTH_REQUIRED') {
        setNeedsAuth(true);
        setPendingConfirm(null);
      } else {
        setErrorMsg(msg);
        onNotify('err', msg);
      }
    } finally {
      setExecutingConfirm(false);
    }
  };

  if (needsAuth) {
    return (
      <div className="flex-1 min-h-0 samay-glass rounded-2xl p-6 sm:p-10 flex flex-col items-center justify-center text-center gap-5">
        <div className="w-14 h-14 rounded-3xl bg-sky-500/12 dark:bg-emerald-500/15 border border-sky-400/25 dark:border-emerald-400/25 flex items-center justify-center">
          <HardDrive className="w-7 h-7 text-[#0E3A5D] dark:text-emerald-300" />
        </div>

        <div className="max-w-md space-y-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-emerald-50">
            Connect Google Drive to SAMAY
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-emerald-200/75 leading-relaxed">
            Browse and search your Google Drive files, import Docs, Sheets, code, images, or PDFs into SAMAY Workspace, and save workspace files directly back to Google Drive.
          </p>
        </div>

        {errorMsg && (
          <div className="max-w-md w-full rounded-xl bg-rose-500/12 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Official Google Sign-In Button Styling */}
        <button
          type="button"
          disabled={isLoggingIn}
          onClick={() => void handleSignIn()}
          className="inline-flex items-center gap-3 px-5 py-2.5 rounded-full bg-white text-[#1f1f1f] border border-[#747775] shadow-sm hover:bg-[#f8f9fa] active:bg-[#eef1f4] transition-colors font-medium text-sm cursor-pointer disabled:opacity-60"
        >
          {isLoggingIn ? (
            <Loader2 className="w-5 h-5 animate-spin text-[#4285F4]" />
          ) : (
            <svg
              version="1.1"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              className="w-5 h-5 block shrink-0"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
              <path fill="none" d="M0 0h48v48H0z" />
            </svg>
          )}
          <span>{isLoggingIn ? 'Signing in...' : 'Sign in with Google'}</span>
        </button>

        <p className="text-[11px] text-slate-500 dark:text-emerald-200/65 max-w-sm">
          Session access stays strictly in memory for this browser tab and clears automatically when you sign out.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 samay-glass rounded-2xl flex flex-col overflow-hidden">
      {/* Connected Account & Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200/70 dark:border-emerald-400/15 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Google Account'}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full border border-white/80 dark:border-emerald-400/30 shrink-0"
            />
          ) : (
            <span className="w-7 h-7 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-xs font-bold shrink-0">
              G
            </span>
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-900 dark:text-emerald-50 truncate">
              {user?.displayName || 'Google Drive Connected'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-emerald-200/70 truncate">
              {user?.email || 'Active session'}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowExportPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 cursor-pointer"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            <span>Save SAMAY File to Drive</span>
          </button>

          <button
            type="button"
            disabled={loadingFiles}
            onClick={() => void fetchFiles(query, filter)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold samay-card text-slate-700 dark:text-emerald-100 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold samay-card text-rose-600 dark:text-rose-300 hover:border-rose-400/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {/* Export SAMAY Workspace File Picker */}
      {showExportPicker && (
        <div className="px-4 py-3 border-b border-slate-200/70 dark:border-emerald-400/15 bg-sky-500/6 dark:bg-emerald-500/8 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-emerald-50">
                Select a SAMAY Workspace file to upload to Google Drive
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                You will be asked to confirm before any file is uploaded to your Drive.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowExportPicker(false)}
              className="p-1 text-slate-500 hover:text-slate-800 dark:text-emerald-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
            {workspaceFiles.length === 0 ? (
              <span className="text-xs text-slate-500 dark:text-emerald-200/70">
                No files in your SAMAY workspace yet.
              </span>
            ) : (
              workspaceFiles.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => setPendingConfirm({ kind: 'upload', node })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl samay-card text-xs font-medium text-slate-800 dark:text-emerald-100 hover:border-sky-400 dark:hover:border-emerald-400/50 cursor-pointer"
                >
                  <CloudUpload className="w-3.5 h-3.5 text-sky-600 dark:text-emerald-400" />
                  <span className="truncate max-w-[180px]">{node.name}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Search & Type Filter */}
      <div className="px-4 py-3 border-b border-slate-200/60 dark:border-emerald-400/12 flex flex-wrap items-center gap-2.5 shrink-0">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchFiles(query, filter);
          }}
          className="relative flex-1 min-w-[200px]"
        >
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Google Drive by file name and press Enter..."
            className="w-full pl-9 pr-3 py-1.5 rounded-xl samay-card text-xs text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 focus:outline-none"
          />
        </form>

        <div className="flex items-center gap-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'docs', label: 'Docs & PDFs' },
              { id: 'code', label: 'Code & Text' },
              { id: 'media', label: 'Images & PDF' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilter(f.id);
                void fetchFiles(query, f.id);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                filter === f.id
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                  : 'samay-card text-slate-600 dark:text-emerald-200/80'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="mx-4 mt-3 rounded-xl bg-rose-500/12 border border-rose-500/25 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Drive Files List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {loadingFiles && driveFiles.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-emerald-200/75">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading your Google Drive files...</span>
          </div>
        ) : driveFiles.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-emerald-200/70">
            No matching files found in Google Drive.
          </div>
        ) : (
          driveFiles.map((file) => {
            const Icon = getDriveFileIcon(file.mimeType);
            const isFolder = file.mimeType === 'application/vnd.google-apps.folder';
            const isBusy = busyFileId === file.id;
            const sizeNum = file.size ? Number(file.size) : 0;

            return (
              <div
                key={file.id}
                className="samay-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 border border-slate-200/70 dark:border-emerald-400/15"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-8 h-8 rounded-lg bg-slate-100/80 dark:bg-emerald-950/70 border border-slate-200/60 dark:border-emerald-400/15 flex items-center justify-center shrink-0 overflow-hidden">
                    {file.iconLink ? (
                      <img
                        src={file.iconLink}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 object-contain"
                      />
                    ) : (
                      <Icon className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-300" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50 truncate">
                      {file.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-emerald-200/65 flex items-center gap-2 flex-wrap">
                      <span>{file.mimeType.replace('application/vnd.google-apps.', 'Google ')}</span>
                      {sizeNum > 0 && <span>· {formatBytes(sizeNum)}</span>}
                      {file.modifiedTime && (
                        <span>· {new Date(file.modifiedTime).toLocaleDateString()}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {!isFolder && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleImport(file)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      <span>Import to SAMAY</span>
                    </button>
                  )}

                  {file.webViewLink && (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in Google Drive"
                      className="p-1.5 rounded-xl samay-card text-slate-600 dark:text-emerald-200 hover:text-slate-950 dark:hover:text-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}

                  {file.ownedByMe && (
                    <button
                      type="button"
                      onClick={() => setPendingConfirm({ kind: 'delete', file })}
                      title="Delete file created with SAMAY from Google Drive"
                      aria-label={`Delete ${file.name} from Google Drive`}
                      className="p-1.5 rounded-xl samay-card text-slate-500 hover:text-rose-600 dark:text-emerald-200/75 dark:hover:text-rose-400 cursor-pointer"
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

      {/* Mandatory Explicit User Confirmation Dialog for Destructive / Mutating Drive Operations */}
      {pendingConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Google Drive action"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          onClick={() => !executingConfirm && setPendingConfirm(null)}
        >
          <div
            className="w-full max-w-md samay-glass rounded-3xl p-5 sm:p-6 border border-white/70 dark:border-emerald-400/25 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span
                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  pendingConfirm.kind === 'delete'
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                    : 'bg-sky-500/15 text-[#0E3A5D] dark:bg-emerald-500/15 dark:text-emerald-300'
                }`}
              >
                {pendingConfirm.kind === 'delete' ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <CloudUpload className="w-5 h-5" />
                )}
              </span>

              <div className="space-y-1">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                  {pendingConfirm.kind === 'delete'
                    ? `Delete "${pendingConfirm.file.name}" from Google Drive?`
                    : `Save "${pendingConfirm.node.name}" to Google Drive?`}
                </h3>
                <p className="text-xs text-slate-600 dark:text-emerald-200/75 leading-relaxed">
                  {pendingConfirm.kind === 'delete'
                    ? 'This will permanently delete the file from your Google Drive account. This action cannot be undone.'
                    : `SAMAY will upload "${pendingConfirm.node.name}" (${formatBytes(
                        pendingConfirm.node.sizeBytes || (pendingConfirm.node.content?.length ?? 0)
                      )}) as a new file in your Google Drive.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => setPendingConfirm(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold samay-card text-slate-700 dark:text-emerald-100 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => void executeConfirmedAction()}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  pendingConfirm.kind === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95'
                }`}
              >
                {executingConfirm && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {pendingConfirm.kind === 'delete' ? 'Confirm Delete' : 'Confirm Upload'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
