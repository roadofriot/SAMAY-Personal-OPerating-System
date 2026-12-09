import { useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Download,
  Edit3,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Globe,
  Grid2x2,
  HardDrive,
  HardDriveDownload,
  Image as ImageIcon,
  List,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SamayState, WebsiteItemKind, WorkspaceNode } from '../../shared/types';
import { samayApi } from '../lib/api';
import {
  detectPreviewType,
  FileCardThumbnail,
  FilePreviewPanel,
  formatBytes,
} from '../components/FilePreviewPanel';
import { GoogleDrivePanel } from '../components/GoogleDrivePanel';
import { ResumableDownloadManager } from '../components/ResumableDownloadManager';

interface FilesWorkspaceViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onAskSamayAboutFile: (prompt: string) => void;
  onOpenWebsiteStudio: () => void;
}

export function FilesWorkspaceView({
  state,
  onStateChange,
  onAskSamayAboutFile,
  onOpenWebsiteStudio,
}: FilesWorkspaceViewProps) {
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(
    () => new Set(['fld-docs', 'fld-src', 'fld-media'])
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('grid');
  const [activeSource, setActiveSource] = useState<'workspace' | 'google-drive'>('workspace');
  const [searchQuery, setSearchQuery] = useState('');

  // Inline create folder/file state
  const [createMode, setCreateMode] = useState<null | {
    kind: 'folder' | 'file';
    parentId: string | null;
  }>(null);
  const [createName, setCreateName] = useState('');
  const [createContent, setCreateContent] = useState('');

  // Rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Active selected file for Preview / Editor panel
  const [openFileId, setOpenFileId] = useState<string | null>(null);
  const [editorName, setEditorName] = useState('');
  const [editorContent, setEditorContent] = useState('');
  const [savingEditor, setSavingEditor] = useState(false);

  // Move modal
  const [movingIds, setMovingIds] = useState<string[] | null>(null);
  const [moveTargetId, setMoveTargetId] = useState<string>('__root__');

  // Direct Publish to Personal Website modal
  const [publishNode, setPublishNode] = useState<WorkspaceNode | null>(null);
  const [pubTitle, setPubTitle] = useState('');
  const [pubKind, setPubKind] = useState<WebsiteItemKind>('article');
  const [pubSummary, setPubSummary] = useState('');
  const [pubLiveUrl, setPubLiveUrl] = useState('');
  const [pubRepoUrl, setPubRepoUrl] = useState('');
  const [pubTags, setPubTags] = useState('');
  const [pubFeatured, setPubFeatured] = useState(true);
  const [publishing, setPublishing] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
    showWebsiteLink?: boolean;
  } | null>(null);

  // Resumable HTTP Range Download Manager state
  const [downloadMgrOpen, setDownloadMgrOpen] = useState(false);
  const [downloadCount, setDownloadCount] = useState<{ active: number; total: number }>({
    active: 0,
    total: 0,
  });
  const [downloadTrigger, setDownloadTrigger] = useState<{
    fileId: string;
    fileName: string;
    mimeType?: string;
    nonce: number;
  } | null>(null);

  const handleQueueResumableDownload = (node: WorkspaceNode) => {
    setDownloadMgrOpen(true);
    setDownloadTrigger({
      fileId: node.id,
      fileName: node.name,
      mimeType: node.mimeType,
      nonce: Date.now(),
    });
  };

  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const files = state.files || [];
  const websiteItems = state.websiteItems || [];

  const folders = useMemo(
    () => files.filter((f) => f.kind === 'folder').sort((a, b) => a.name.localeCompare(b.name)),
    [files]
  );

  const breadcrumbs = useMemo(() => {
    const chain: WorkspaceNode[] = [];
    let curr = currentFolderId;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const found = files.find((f) => f.id === curr);
      if (!found) break;
      chain.unshift(found);
      curr = found.parentId;
    }
    return chain;
  }, [files, currentFolderId]);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? files.filter(
          (f) =>
            f.name.toLowerCase().includes(q) ||
            (f.content && f.content.toLowerCase().includes(q))
        )
      : files.filter((f) => f.parentId === currentFolderId);

    return [...list].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [files, currentFolderId, searchQuery]);

  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((item) => selectedIds.has(item.id));

  const openFileNode = openFileId ? files.find((f) => f.id === openFileId) ?? null : null;

  const notify = (kind: 'ok' | 'err', text: string, showWebsiteLink = false) => {
    setFeedback({ kind, text, showWebsiteLink });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleItems.forEach((item) => next.delete(item.id));
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        visibleItems.forEach((item) => next.add(item.id));
        return next;
      });
    }
  };

  const toggleExpandFolder = (id: string) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openPreviewForFile = (node: WorkspaceNode) => {
    setOpenFileId(node.id);
    setEditorName(node.name);
    setEditorContent(node.content ?? '');
  };

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []).slice(0, 5);
    if (picked.length === 0) return;
    setBusy(true);

    let lastUploaded: WorkspaceNode | null = null;
    try {
      for (const file of picked) {
        if (file.size > 8 * 1024 * 1024) {
          notify('err', `"${file.name}" exceeds the 8 MB upload limit.`);
          continue;
        }
        const isBinary = file.type.startsWith('image/') || file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

        if (isBinary) {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
            reader.readAsDataURL(file);
          });
          const { node, state: next } = await samayApi.createFileNode({
            parentId: currentFolderId,
            name: file.name,
            kind: 'file',
            mimeType: file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'image/png'),
            dataUrl,
            sizeBytes: file.size,
          });
          onStateChange(next);
          lastUploaded = node;
        } else {
          const textContent = await file.text();
          const { node, state: next } = await samayApi.createFileNode({
            parentId: currentFolderId,
            name: file.name,
            kind: 'file',
            mimeType: file.type || 'text/plain',
            content: textContent,
            sizeBytes: file.size,
          });
          onStateChange(next);
          lastUploaded = node;
        }
      }

      if (lastUploaded) {
        openPreviewForFile(lastUploaded);
        notify('ok', `Uploaded "${lastUploaded.name}" to workspace.`);
      }
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setBusy(false);
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createMode || !createName.trim()) return;
    setBusy(true);
    try {
      const { node, state: next } = await samayApi.createFileNode({
        parentId: createMode.parentId,
        name: createName.trim(),
        kind: createMode.kind,
        content: createMode.kind === 'file' ? createContent : undefined,
      });
      onStateChange(next);
      if (createMode.parentId) {
        setExpandedFolders((prev) => new Set(prev).add(createMode.parentId!));
      }
      if (node.kind === 'file') {
        openPreviewForFile(node);
      } else {
        setExpandedFolders((prev) => new Set(prev).add(node.id));
      }
      setCreateMode(null);
      setCreateName('');
      setCreateContent('');
      notify('ok', `Created ${node.kind} "${node.name}".`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Creation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditor = async () => {
    if (!openFileNode) return;
    setSavingEditor(true);
    try {
      const { state: next } = await samayApi.updateFileNode(openFileNode.id, {
        name: editorName.trim() || openFileNode.name,
        content: editorContent,
      });
      onStateChange(next);
      notify('ok', `Saved "${editorName.trim() || openFileNode.name}".`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingEditor(false);
    }
  };

  const handleCommitRename = async (id: string) => {
    const clean = renameDraft.trim();
    if (!clean) {
      setRenamingId(null);
      return;
    }
    setBusy(true);
    try {
      const { state: next } = await samayApi.updateFileNode(id, { name: clean });
      onStateChange(next);
      if (openFileId === id) setEditorName(clean);
      setRenamingId(null);
      notify('ok', `Renamed to "${clean}".`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Rename failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteIds = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    try {
      const { state: next } = await samayApi.bulkDeleteFiles(ids);
      onStateChange(next);
      setSelectedIds((prev) => {
        const copy = new Set(prev);
        ids.forEach((id) => copy.delete(id));
        return copy;
      });
      if (openFileId && !next.files.some((f) => f.id === openFileId)) {
        setOpenFileId(null);
      }
      if (currentFolderId && !next.files.some((f) => f.id === currentFolderId)) {
        setCurrentFolderId(null);
      }
      notify('ok', `Deleted ${ids.length} item${ids.length > 1 ? 's' : ''}.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMove = async () => {
    if (!movingIds || movingIds.length === 0) return;
    setBusy(true);
    try {
      const target = moveTargetId === '__root__' ? null : moveTargetId;
      const { state: next } = await samayApi.bulkMoveFiles(movingIds, target);
      onStateChange(next);
      setMovingIds(null);
      setSelectedIds(new Set());
      notify('ok', `Moved ${movingIds.length} item${movingIds.length > 1 ? 's' : ''}.`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Move failed.');
    } finally {
      setBusy(false);
    }
  };

  const openPublishModal = (node: WorkspaceNode) => {
    const pType = detectPreviewType(node);
    const defaultKind: WebsiteItemKind =
      pType === 'image'
        ? 'media'
        : pType === 'pdf'
        ? 'document'
        : pType === 'code'
        ? 'code'
        : 'article';

    setPublishNode(node);
    setPubTitle(node.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    setPubKind(defaultKind);
    setPubSummary(
      pType === 'image'
        ? `Visual asset published from SAMAY Workspace (${node.name}).`
        : pType === 'pdf'
        ? `PDF document shared directly from SAMAY Workspace (${node.name}).`
        : (node.content || '').replace(/^#+\s*/gm, '').trim().slice(0, 160) ||
          `Published workspace file ${node.name}.`
    );
    setPubLiveUrl('');
    setPubRepoUrl('');
    setPubTags(
      pType === 'code'
        ? `${node.language || 'code'}, workspace`
        : pType === 'image'
        ? 'media, gallery'
        : pType === 'pdf'
        ? 'pdf, document'
        : 'markdown, notes'
    );
    setPubFeatured(true);
  };

  const handlePublishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publishNode || !pubTitle.trim()) return;
    setPublishing(true);
    try {
      const pType = detectPreviewType(publishNode);
      const { state: next } = await samayApi.createWebsiteItem({
        title: pubTitle.trim(),
        kind: pubKind,
        summary: pubSummary.trim(),
        body: publishNode.content || undefined,
        coverImageUrl: pType === 'image' ? publishNode.dataUrl : undefined,
        fileDataUrl: publishNode.dataUrl,
        fileMimeType: publishNode.mimeType,
        sourceFileId: publishNode.id,
        liveUrl: pubLiveUrl.trim() || undefined,
        repoUrl: pubRepoUrl.trim() || undefined,
        tags: pubTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        featured: pubFeatured,
        published: true,
      });
      onStateChange(next);
      setPublishNode(null);
      notify('ok', `Added "${pubTitle.trim()}" directly to your website!`, true);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'Could not publish to website.');
    } finally {
      setPublishing(false);
    }
  };

  const getFolderPathLabel = (folderId: string): string => {
    const names: string[] = [];
    let curr: string | null = folderId;
    const seen = new Set<string>();
    while (curr && !seen.has(curr)) {
      seen.add(curr);
      const node = files.find((f) => f.id === curr);
      if (!node) break;
      names.unshift(node.name);
      curr = node.parentId;
    }
    return `/${names.join('/')}`;
  };

  const renderFolderTree = (parentId: string | null, depth = 0) => {
    const childFolders = folders.filter((f) => f.parentId === parentId);
    return childFolders.map((folder) => {
      const hasSubfolders = folders.some((f) => f.parentId === folder.id);
      const isExpanded = expandedFolders.has(folder.id);
      const isCurrent = currentFolderId === folder.id;
      const childCount = files.filter((f) => f.parentId === folder.id).length;

      return (
        <div key={folder.id}>
          <div
            className={`group flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs transition-colors cursor-pointer ${
              isCurrent
                ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500/20 dark:text-emerald-200 font-medium'
                : 'text-slate-700 dark:text-emerald-100/80 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
            }`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpandFolder(folder.id);
                }}
                aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
                className="p-0.5 opacity-70 hover:opacity-100"
              >
                {hasSubfolders ? (
                  isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )
                ) : (
                  <span className="inline-block w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentFolderId(folder.id);
                  setSearchQuery('');
                  setExpandedFolders((prev) => new Set(prev).add(folder.id));
                }}
                className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
              >
                {isCurrent || isExpanded ? (
                  <FolderOpen className="w-3.5 h-3.5 shrink-0 text-sky-400 dark:text-emerald-400" />
                ) : (
                  <Folder className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-emerald-400/80" />
                )}
                <span className="truncate">{folder.name}</span>
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCreateMode({ kind: 'folder', parentId: folder.id });
                  setCreateName('');
                }}
                title={`New subfolder inside ${folder.name}`}
                aria-label={`New subfolder inside ${folder.name}`}
                className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-white/20 transition-opacity"
              >
                <FolderPlus className="w-3 h-3" />
              </button>
              <span className="font-mono text-[10px] tabular-nums opacity-65">{childCount}</span>
            </div>
          </div>

          {isExpanded && renderFolderTree(folder.id, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="h-full flex flex-col p-4 sm:p-6 gap-4 max-w-[1440px] mx-auto">
      {/* Top Action Header with Clean Segmented Source Tabs */}
      <div className="samay-glass rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div
            role="tablist"
            aria-label="File storage source"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100/90 dark:bg-emerald-950/70 border border-slate-200/70 dark:border-emerald-400/15"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSource === 'workspace'}
              onClick={() => setActiveSource('workspace')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeSource === 'workspace'
                  ? 'bg-white dark:bg-emerald-500 text-slate-900 dark:text-emerald-950 shadow-xs'
                  : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-900 dark:hover:text-emerald-50'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              <span>Workspace</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSource === 'google-drive'}
              onClick={() => setActiveSource('google-drive')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeSource === 'google-drive'
                  ? 'bg-white dark:bg-emerald-500 text-slate-900 dark:text-emerald-950 shadow-xs'
                  : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-900 dark:hover:text-emerald-50'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Google Drive</span>
            </button>
          </div>
          <span className="hidden xl:inline text-xs text-slate-500 dark:text-emerald-200/70">
            {activeSource === 'google-drive'
              ? 'Browse native Google Drive files and import into SAMAY'
              : `${files.length} workspace items`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif,.pdf,.md,.markdown,.ts,.tsx,.js,.jsx,.py,.json,.css,.html,.txt,.sql,.sh"
            onChange={handleUploadFiles}
            className="hidden"
          />

          {activeSource === 'workspace' && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => uploadInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-800 dark:text-emerald-100 hover:bg-slate-100 dark:hover:bg-emerald-500/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCreateMode({ kind: 'folder', parentId: currentFolderId });
                  setCreateName('');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{currentFolderId ? 'Subfolder' : 'Folder'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCreateMode({ kind: 'file', parentId: currentFolderId });
                  setCreateName('');
                  setCreateContent('');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-800 dark:text-emerald-100 hover:bg-slate-100 dark:hover:bg-emerald-500/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>File</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setDownloadMgrOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
              downloadMgrOpen || downloadCount.active > 0
                ? 'bg-[#0E3A5D] text-white border-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 dark:border-emerald-400'
                : 'border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-800 dark:text-emerald-100'
            }`}
          >
            <HardDriveDownload className="w-3.5 h-3.5" />
            <span>
              Downloads
              {downloadCount.total > 0 ? ` (${downloadCount.active || downloadCount.total})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenWebsiteStudio}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#071F17]/80 text-slate-800 dark:text-emerald-100 hover:bg-slate-100 dark:hover:bg-emerald-500/15 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Website ({websiteItems.filter((w) => w.published).length})</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.kind === 'ok'
              ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25'
              : 'bg-rose-500/12 text-rose-700 dark:text-rose-200 border border-rose-500/25'
          }`}
        >
          <div className="flex items-center gap-3 flex-wrap">
            <span>{feedback.text}</span>
            {feedback.showWebsiteLink && (
              <button
                type="button"
                onClick={onOpenWebsiteStudio}
                className="underline font-semibold cursor-pointer"
              >
                Open My Website →
              </button>
            )}
          </div>
          <button onClick={() => setFeedback(null)} aria-label="Dismiss notification">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Google Drive Explorer OR Main 3-Pane Responsive Workspace Explorer */}
      {activeSource === 'google-drive' ? (
        <GoogleDrivePanel
          state={state}
          currentFolderId={currentFolderId}
          onStateChange={onStateChange}
          onImportedFile={(node) => {
            setActiveSource('workspace');
            openPreviewForFile(node);
          }}
          onNotify={(kind, text) => notify(kind, text)}
        />
      ) : (
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Folder Tree */}
        <aside className="lg:col-span-3 samay-glass rounded-2xl p-3 flex flex-col min-h-[200px] lg:min-h-0 overflow-hidden">
          <div className="flex items-center justify-between px-2 pb-2 mb-2 border-b border-slate-200/70 dark:border-emerald-400/15">
            <span className="text-xs font-semibold text-slate-700 dark:text-emerald-200">
              Folder Tree
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-emerald-300/60">
              {files.length} items
            </span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5 pr-1">
            <button
              type="button"
              onClick={() => {
                setCurrentFolderId(null);
                setSearchQuery('');
              }}
              className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                currentFolderId === null
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500/20 dark:text-emerald-200 font-medium'
                  : 'text-slate-700 dark:text-emerald-100/80 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
              }`}
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-sky-400 dark:text-emerald-400" />
                <span>Workspace Root</span>
              </span>
              <span className="font-mono text-[10px] tabular-nums opacity-65">
                {files.filter((f) => f.parentId === null).length}
              </span>
            </button>

            {renderFolderTree(null, 0)}
          </div>
        </aside>

        {/* Center File List / Grid + Selection Bar */}
        <section
          className={`${
            openFileNode ? 'lg:col-span-5' : 'lg:col-span-9'
          } samay-glass rounded-2xl flex flex-col min-h-[340px] lg:min-h-0 overflow-hidden`}
        >
          {/* Breadcrumbs + Search + View Switch */}
          <div className="px-4 py-3 border-b border-slate-200/70 dark:border-emerald-400/15 flex flex-wrap items-center justify-between gap-2.5">
            <nav className="flex items-center gap-1 text-xs min-w-0 flex-wrap" aria-label="Folder path">
              <button
                type="button"
                onClick={() => setCurrentFolderId(null)}
                className="font-medium text-slate-600 dark:text-emerald-200/80 hover:text-[#0E3A5D] dark:hover:text-emerald-200"
              >
                Workspace
              </button>
              {breadcrumbs.map((crumb) => (
                <span key={crumb.id} className="inline-flex items-center gap-1">
                  <ChevronRight className="w-3 h-3 text-slate-400" />
                  <button
                    type="button"
                    onClick={() => setCurrentFolderId(crumb.id)}
                    className="font-medium text-slate-800 dark:text-emerald-100 hover:underline"
                  >
                    {crumb.name}
                  </button>
                </span>
              ))}
            </nav>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search files..."
                  className="pl-8 pr-3 py-1.5 rounded-xl text-xs bg-white/80 dark:bg-[#051811]/80 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 focus:outline-none w-36 sm:w-44"
                />
              </div>

              <div className="inline-flex rounded-xl border border-slate-200/80 dark:border-emerald-400/20 overflow-hidden bg-white/70 dark:bg-[#051811]/70">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="List view"
                  className={`p-1.5 cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                      : 'text-slate-500 dark:text-emerald-200/70'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Grid view"
                  className={`p-1.5 cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                      : 'text-slate-500 dark:text-emerald-200/70'
                  }`}
                >
                  <Grid2x2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Selection & Select All Bulk Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-200/60 dark:border-emerald-400/12 bg-slate-50/60 dark:bg-[#051811]/45 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleToggleSelectAll}
                disabled={visibleItems.length === 0}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-700 dark:text-emerald-100 hover:bg-slate-200/60 dark:hover:bg-emerald-400/15 disabled:opacity-40 transition-colors whitespace-nowrap cursor-pointer"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-slate-400 dark:text-emerald-300/60" />
                )}
                <span>{allVisibleSelected ? 'Deselect All' : 'Select All'}</span>
              </button>

              {selectedIds.size > 0 && (
                <span className="text-xs font-mono tabular-nums text-sky-700 dark:text-emerald-300 font-medium">
                  {selectedIds.size} selected
                </span>
              )}
            </div>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMovingIds(Array.from(selectedIds));
                    setMoveTargetId('__root__');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:border-sky-400 whitespace-nowrap cursor-pointer"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>Move</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeleteIds(Array.from(selectedIds))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25 hover:bg-rose-500/20 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete Selected</span>
                </button>
              </div>
            )}
          </div>

          {/* Inline Create Form */}
          {createMode && (
            <form
              onSubmit={handleCreateSubmit}
              className="p-4 border-b border-slate-200/70 dark:border-emerald-400/15 bg-sky-50/70 dark:bg-emerald-950/45 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-emerald-100">
                <span>
                  Create {createMode.kind === 'folder' ? 'Folder / Subfolder' : 'File'}{' '}
                  {createMode.parentId
                    ? `in ${getFolderPathLabel(createMode.parentId)}`
                    : 'at Workspace Root'}
                </span>
                <button
                  type="button"
                  onClick={() => setCreateMode(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  autoFocus
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder={
                    createMode.kind === 'folder'
                      ? 'Folder name (e.g. projects, assets)'
                      : 'File name (e.g. case-study.md, app.ts)'
                  }
                  className="flex-1 min-w-[200px] rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !createName.trim()}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-45 cursor-pointer"
                >
                  Create
                </button>
              </div>
              {createMode.kind === 'file' && (
                <textarea
                  value={createContent}
                  onChange={(e) => setCreateContent(e.target.value)}
                  rows={3}
                  placeholder="Initial file content (optional)..."
                  className="w-full rounded-xl px-3 py-2 text-xs font-mono bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              )}
            </form>
          )}

          {/* Items Container */}
          <div className="flex-1 overflow-y-auto p-3">
            {visibleItems.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <FolderOpen className="w-9 h-9 mx-auto text-slate-300 dark:text-emerald-500/40" />
                <p className="text-sm font-medium text-slate-700 dark:text-emerald-100">
                  {searchQuery ? 'No matching files or folders' : 'This folder is empty'}
                </p>
                <p className="text-xs text-slate-500 dark:text-emerald-200/60">
                  Upload an image/PDF or create a subfolder or file above.
                </p>
              </div>
            ) : viewMode === 'list' ? (
              <div className="space-y-1">
                {visibleItems.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  const isRenaming = renamingId === item.id;
                  const isOpen = openFileId === item.id;
                  const pType = item.kind === 'file' ? detectPreviewType(item) : null;

                  return (
                    <div
                      key={item.id}
                      className={`group flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition-all ${
                        isSelected
                          ? 'bg-sky-50/90 dark:bg-emerald-500/15 border-sky-300/80 dark:border-emerald-400/35'
                          : isOpen
                          ? 'bg-white/95 dark:bg-emerald-900/35 border-slate-300 dark:border-emerald-400/30'
                          : 'border-transparent hover:bg-white/75 dark:hover:bg-emerald-400/8'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => toggleSelect(item.id)}
                          aria-label={`Select ${item.name}`}
                          className="shrink-0 text-slate-400 hover:text-[#0E3A5D] dark:hover:text-emerald-300 cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>

                        {item.kind === 'folder' ? (
                          <Folder className="w-4 h-4 shrink-0 text-sky-600 dark:text-emerald-400" />
                        ) : pType === 'image' && item.dataUrl ? (
                          <img
                            src={item.dataUrl}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-7 h-7 rounded-lg object-cover border border-slate-200 dark:border-emerald-400/25 shrink-0"
                          />
                        ) : pType === 'image' ? (
                          <ImageIcon className="w-4 h-4 shrink-0 text-sky-500" />
                        ) : pType === 'pdf' ? (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-300 font-mono text-[9px] font-bold shrink-0">
                            PDF
                          </span>
                        ) : pType === 'code' ? (
                          <FileCode2 className="w-4 h-4 shrink-0 text-indigo-600 dark:text-teal-300" />
                        ) : (
                          <FileText className="w-4 h-4 shrink-0 text-slate-500 dark:text-emerald-200/75" />
                        )}

                        {isRenaming ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleCommitRename(item.id);
                            }}
                            className="flex items-center gap-1.5 flex-1"
                          >
                            <input
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => void handleCommitRename(item.id)}
                              className="flex-1 rounded-lg px-2 py-1 text-xs bg-white dark:bg-[#051811] border border-sky-400 dark:border-emerald-400 text-slate-900 dark:text-emerald-50 focus:outline-none"
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (item.kind === 'folder') {
                                setCurrentFolderId(item.id);
                                setSearchQuery('');
                                setExpandedFolders((prev) => new Set(prev).add(item.id));
                              } else {
                                openPreviewForFile(item);
                              }
                            }}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <div className="text-sm font-medium text-slate-900 dark:text-emerald-50 truncate">
                              {item.name}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-emerald-200/55">
                              {item.kind === 'folder'
                                ? `${files.filter((f) => f.parentId === item.id).length} items`
                                : `${pType?.toUpperCase() || 'FILE'} · ${formatBytes(item.sizeBytes)}`}
                            </div>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0 opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                        {item.kind === 'file' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleQueueResumableDownload(item)}
                              title="Download with Pause / Resume (HTTP Range)"
                              aria-label={`Download ${item.name}`}
                              className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/12 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openPublishModal(item)}
                              title="Add to My Website"
                              aria-label={`Publish ${item.name} to website`}
                              className="p-1.5 rounded-lg text-sky-600 dark:text-emerald-300 hover:bg-sky-500/12 dark:hover:bg-emerald-400/15 cursor-pointer"
                            >
                              <Globe className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {item.kind === 'folder' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCreateMode({ kind: 'folder', parentId: item.id });
                              setCreateName('');
                            }}
                            title="Create subfolder"
                            aria-label={`Create subfolder in ${item.name}`}
                            className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:bg-slate-200/60 dark:hover:bg-emerald-400/15 cursor-pointer"
                          >
                            <FolderPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(item.id);
                            setRenameDraft(item.name);
                          }}
                          title="Rename"
                          aria-label={`Rename ${item.name}`}
                          className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:bg-slate-200/60 dark:hover:bg-emerald-400/15 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteIds([item.id])}
                          title="Delete"
                          aria-label={`Delete ${item.name}`}
                          className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 ${
                  openFileNode ? 'sm:grid-cols-2' : 'sm:grid-cols-2 xl:grid-cols-3'
                } gap-3`}
              >
                {visibleItems.map((item) => {
                  const isSelected = selectedIds.has(item.id);
                  const isOpen = openFileId === item.id;

                  return (
                    <div
                      key={item.id}
                      className={`group rounded-2xl p-3 border transition-all flex flex-col justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-sky-50/90 dark:bg-emerald-500/15 border-sky-400/80 dark:border-emerald-400/40'
                          : isOpen
                          ? 'bg-white dark:bg-emerald-950/60 border-sky-400 dark:border-emerald-400/50 shadow-md'
                          : 'samay-card hover:border-sky-300 dark:hover:border-emerald-400/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleSelect(item.id)}
                          aria-label={`Select ${item.name}`}
                          className="text-slate-400 hover:text-[#0E3A5D] dark:hover:text-emerald-300 cursor-pointer"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>

                        <div className="flex items-center gap-1">
                          {item.kind === 'file' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleQueueResumableDownload(item)}
                                title="Download with Pause / Resume (HTTP Range)"
                                aria-label={`Download ${item.name}`}
                                className="p-1 rounded-lg text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/12 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openPublishModal(item)}
                                title="Add to My Website"
                                aria-label={`Publish ${item.name} to website`}
                                className="p-1 rounded-lg text-sky-600 dark:text-emerald-300 hover:bg-sky-500/12 cursor-pointer"
                              >
                                <Globe className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(item.id);
                              setRenameDraft(item.name);
                              setViewMode('list');
                            }}
                            aria-label={`Rename ${item.name}`}
                            className="p-1 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-emerald-200 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteIds([item.id])}
                            aria-label={`Delete ${item.name}`}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (item.kind === 'folder') {
                            setCurrentFolderId(item.id);
                            setSearchQuery('');
                            setExpandedFolders((prev) => new Set(prev).add(item.id));
                          } else {
                            openPreviewForFile(item);
                          }
                        }}
                        className="text-left space-y-2.5 cursor-pointer"
                      >
                        {item.kind === 'folder' ? (
                          <div className="w-full h-28 rounded-xl bg-gradient-to-br from-sky-500/12 via-sky-400/5 to-transparent dark:from-emerald-500/18 dark:via-emerald-500/6 border border-sky-400/20 dark:border-emerald-400/20 flex flex-col items-center justify-center gap-1.5">
                            <Folder className="w-9 h-9 text-[#0E3A5D] dark:text-emerald-300" />
                            <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-emerald-200/70">
                              {files.filter((f) => f.parentId === item.id).length} items
                            </span>
                          </div>
                        ) : (
                          <FileCardThumbnail node={item} />
                        )}

                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50 truncate">
                            {item.name}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-emerald-200/60">
                            {item.kind === 'folder'
                              ? 'Folder'
                              : `${detectPreviewType(item).toUpperCase()} · ${formatBytes(
                                  item.sizeBytes
                                )}`}
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Right File Preview & Editor Panel */}
        {openFileNode && (
          <FilePreviewPanel
            node={openFileNode}
            editorName={editorName}
            editorContent={editorContent}
            onChangeName={setEditorName}
            onChangeContent={setEditorContent}
            saving={savingEditor}
            onSave={() => void handleSaveEditor()}
            onClose={() => setOpenFileId(null)}
            onAskSamay={() =>
              onAskSamayAboutFile(
                `Review and help me improve the workspace file "${editorName}":\n\n\`\`\`\n${editorContent.slice(
                  0,
                  4000
                )}\n\`\`\``
              )
            }
            onPublishToWebsite={openPublishModal}
            isPublishedToWebsite={websiteItems.some((w) => w.sourceFileId === openFileNode.id)}
          />
        )}
      </div>
      )}

      {/* Move Selected Modal */}
      {movingIds && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={() => setMovingIds(null)}
        >
          <div
            className="w-full max-w-md samay-glass rounded-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-emerald-50">
                Move {movingIds.length} Selected Item{movingIds.length > 1 ? 's' : ''}
              </h3>
              <button onClick={() => setMovingIds(null)} className="text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              value={moveTargetId}
              onChange={(e) => setMoveTargetId(e.target.value)}
              className="w-full rounded-xl px-3 py-2.5 text-sm bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50"
            >
              <option value="__root__">/ (Workspace Root)</option>
              {folders
                .filter((f) => !movingIds.includes(f.id))
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {getFolderPathLabel(f.id)}
                  </option>
                ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMovingIds(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmMove()}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950"
              >
                Move Here
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Direct Add to My Website Modal */}
      {publishNode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setPublishNode(null)}
        >
          <form
            onSubmit={handlePublishSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg samay-glass rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-[#0E3A5D] dark:text-emerald-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                  Add "{publishNode.name}" to My Website
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPublishNode(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                    Display Title
                  </label>
                  <input
                    required
                    value={pubTitle}
                    onChange={(e) => setPubTitle(e.target.value)}
                    className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                    Section Type
                  </label>
                  <select
                    value={pubKind}
                    onChange={(e) => setPubKind(e.target.value as WebsiteItemKind)}
                    className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                  >
                    <option value="project">Project</option>
                    <option value="article">Article / Notes</option>
                    <option value="media">Media / Image</option>
                    <option value="document">Document / PDF</option>
                    <option value="code">Code Showcase</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                  Summary
                </label>
                <textarea
                  rows={2}
                  value={pubSummary}
                  onChange={(e) => setPubSummary(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                    Live Demo URL (optional)
                  </label>
                  <input
                    value={pubLiveUrl}
                    onChange={(e) => setPubLiveUrl(e.target.value)}
                    placeholder="https://your-project.com"
                    className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                    GitHub / Source URL (optional)
                  </label>
                  <input
                    value={pubRepoUrl}
                    onChange={(e) => setPubRepoUrl(e.target.value)}
                    placeholder="https://github.com/..."
                    className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <input
                  value={pubTags}
                  onChange={(e) => setPubTags(e.target.value)}
                  placeholder="Tags (comma separated)"
                  className="flex-1 min-w-[180px] rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-emerald-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pubFeatured}
                    onChange={(e) => setPubFeatured(e.target.checked)}
                    className="rounded"
                  />
                  <span>Featured on homepage</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPublishNode(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishing || !pubTitle.trim()}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-50 cursor-pointer"
              >
                {publishing ? 'Publishing...' : 'Publish to My Website'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ResumableDownloadManager
        open={downloadMgrOpen}
        onClose={() => setDownloadMgrOpen(false)}
        queuedTrigger={downloadTrigger}
        onCountChange={(active, total) => setDownloadCount({ active, total })}
      />
    </div>
  );
}
