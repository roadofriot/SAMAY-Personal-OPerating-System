import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCode2,
  FileText,
  Globe,
  Image as ImageIcon,
  MessageSquare,
  Save,
  X,
} from 'lucide-react';
import type { WorkspaceNode } from '../../shared/types';
import { MarkdownView } from './MarkdownView';

export type PreviewFileKind = 'image' | 'markdown' | 'code' | 'pdf' | 'text';

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'json',
  'css',
  'html',
  'yml',
  'yaml',
  'sql',
  'sh',
  'bash',
  'go',
  'rs',
  'java',
  'c',
  'cpp',
  'rb',
  'php',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

export function detectPreviewType(node: WorkspaceNode): PreviewFileKind {
  const mime = (node.mimeType || '').toLowerCase();
  const ext = node.name.split('.').pop()?.toLowerCase() ?? '';
  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext) || node.language === 'image') {
    return 'image';
  }
  if (mime === 'application/pdf' || ext === 'pdf' || node.language === 'pdf') {
    return 'pdf';
  }
  if (ext === 'md' || ext === 'markdown' || node.language === 'markdown' || mime === 'text/markdown') {
    return 'markdown';
  }
  if (CODE_EXTENSIONS.has(ext) || (node.language && node.language !== 'plaintext')) {
    return 'code';
  }
  return 'text';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function base64PdfToBlobUrl(dataUrl: string): string | null {
  try {
    const match = /^data:application\/pdf;base64,([a-zA-Z0-9+/=]+)$/.exec(dataUrl);
    if (!match) return null;
    const bin = atob(match[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/** Compact type-aware thumbnail used inside FilesWorkspaceView Grid Cards */
export function FileCardThumbnail({ node }: { node: WorkspaceNode }) {
  const kind = detectPreviewType(node);

  if (kind === 'image' && node.dataUrl) {
    return (
      <div className="w-full h-28 rounded-xl overflow-hidden bg-slate-100 dark:bg-[#051811] border border-slate-200/70 dark:border-emerald-400/20">
        <img
          src={node.dataUrl}
          alt={node.name}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  if (kind === 'pdf') {
    return (
      <div className="w-full h-28 rounded-xl bg-gradient-to-br from-rose-500/15 via-rose-500/8 to-amber-500/10 border border-rose-400/25 flex flex-col items-center justify-center gap-1.5 px-3 text-center">
        <span className="px-2.5 py-0.5 rounded-md bg-rose-600 text-white font-mono text-[10px] font-bold tracking-wider">
          PDF
        </span>
        <span className="text-[11px] font-medium text-slate-700 dark:text-emerald-100 line-clamp-1">
          {node.name}
        </span>
        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-emerald-200/65">
          {formatBytes(node.sizeBytes)}
        </span>
      </div>
    );
  }

  if (kind === 'code') {
    const snippet = (node.content || '').split('\n').slice(0, 4).join('\n');
    return (
      <div className="w-full h-28 rounded-xl bg-[#071913] border border-emerald-400/20 p-2.5 overflow-hidden text-left">
        <div className="flex items-center justify-between mb-1">
          <span className="font-mono text-[9px] uppercase tracking-wider text-emerald-300">
            {node.language || 'code'}
          </span>
          <Code2 className="w-3 h-3 text-emerald-400/70" />
        </div>
        <pre className="font-mono text-[10px] leading-snug text-emerald-100/85 overflow-hidden whitespace-pre-wrap">
          {snippet || '// Empty file'}
        </pre>
      </div>
    );
  }

  if (kind === 'markdown') {
    const previewLines = (node.content || '')
      .replace(/^#+\s*/gm, '')
      .split('\n')
      .filter(Boolean)
      .slice(0, 3)
      .join(' ');
    return (
      <div className="w-full h-28 rounded-xl bg-white/80 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 p-3 flex flex-col justify-between text-left">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[9px] uppercase tracking-wider text-sky-600 dark:text-emerald-300 font-semibold">
            Markdown
          </span>
          <FileText className="w-3 h-3 text-sky-500 dark:text-emerald-400" />
        </div>
        <p className="text-[11px] text-slate-600 dark:text-emerald-100/75 line-clamp-3 leading-relaxed">
          {previewLines || 'Empty markdown document'}
        </p>
      </div>
    );
  }

  return (
    <div className="w-full h-28 rounded-xl bg-slate-100/80 dark:bg-[#051811]/80 border border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-center">
      <FileText className="w-7 h-7 text-slate-400 dark:text-emerald-300/60" />
    </div>
  );
}

interface FilePreviewPanelProps {
  node: WorkspaceNode;
  editorName: string;
  editorContent: string;
  onChangeName: (v: string) => void;
  onChangeContent: (v: string) => void;
  saving: boolean;
  onSave: () => void;
  onClose: () => void;
  onAskSamay: () => void;
  onPublishToWebsite: (node: WorkspaceNode) => void;
  isPublishedToWebsite: boolean;
}

export function FilePreviewPanel({
  node,
  editorName,
  editorContent,
  onChangeName,
  onChangeContent,
  saving,
  onSave,
  onClose,
  onAskSamay,
  onPublishToWebsite,
  isPublishedToWebsite,
}: FilePreviewPanelProps) {
  const fileKind = detectPreviewType(node);
  const isBinary = fileKind === 'image' || fileKind === 'pdf';

  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Reset to preview when switching files
  useEffect(() => {
    setMode('preview');
    setImgDims(null);
  }, [node.id]);

  // Create & revoke Blob URL cleanly for PDF preview
  const pdfBlobUrl = useMemo(() => {
    if (fileKind !== 'pdf' || !node.dataUrl) return null;
    return base64PdfToBlobUrl(node.dataUrl);
  }, [fileKind, node.dataUrl]);

  useEffect(() => {
    return () => {
      if (pdfBlobUrl) URL.revokeObjectURL(pdfBlobUrl);
    };
  }, [pdfBlobUrl]);

  const wordCount = useMemo(() => {
    if (isBinary) return 0;
    const words = editorContent.trim().split(/\s+/).filter(Boolean);
    return words.length;
  }, [editorContent, isBinary]);

  const lineList = useMemo(() => editorContent.split('\n'), [editorContent]);

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(editorContent).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleDownload = () => {
    const a = document.createElement('a');
    if (node.dataUrl) {
      a.href = node.dataUrl;
    } else {
      const blob = new Blob([editorContent], { type: node.mimeType || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      a.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    a.download = editorName || node.name;
    a.click();
  };

  const kindBadge =
    fileKind === 'image'
      ? { label: 'IMAGE', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300', icon: ImageIcon }
      : fileKind === 'pdf'
      ? { label: 'PDF', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300', icon: FileText }
      : fileKind === 'markdown'
      ? { label: 'MARKDOWN', cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300', icon: FileText }
      : fileKind === 'code'
      ? {
          label: (node.language || 'CODE').toUpperCase(),
          cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
          icon: FileCode2,
        }
      : { label: 'TEXT', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300', icon: FileText };

  const BadgeIcon = kindBadge.icon;
  const updatedLabel = new Date(node.updatedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <section className="lg:col-span-4 samay-glass rounded-2xl flex flex-col min-h-[420px] lg:min-h-0 overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-mono text-[10px] font-semibold shrink-0 ${kindBadge.cls}`}
          >
            <BadgeIcon className="w-3 h-3" />
            <span>{kindBadge.label}</span>
          </span>
          {mode === 'edit' && !isBinary ? (
            <input
              value={editorName}
              onChange={(e) => onChangeName(e.target.value)}
              aria-label="Edit file name"
              className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-slate-900 dark:text-emerald-50 focus:outline-none border-b border-sky-400 dark:border-emerald-400"
            />
          ) : (
            <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50 truncate">
              {editorName || node.name}
            </h2>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isBinary && (
            <div className="inline-flex rounded-xl border border-slate-200/80 dark:border-emerald-400/20 overflow-hidden bg-white/70 dark:bg-[#051811]/70 mr-1">
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  mode === 'preview'
                    ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                    : 'text-slate-600 dark:text-emerald-200/75'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  mode === 'edit'
                    ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                    : 'text-slate-600 dark:text-emerald-200/75'
                }`}
              >
                <Edit3 className="w-3 h-3" />
                <span>Edit</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleDownload}
            title="Download file"
            aria-label="Download file"
            className="p-1.5 rounded-lg text-slate-500 dark:text-emerald-200/75 hover:bg-slate-200/60 dark:hover:bg-emerald-400/15 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body: Type-Specific Preview Card OR Editor */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {mode === 'edit' && !isBinary ? (
          <textarea
            value={editorContent}
            onChange={(e) => onChangeContent(e.target.value)}
            spellCheck={false}
            className="w-full h-full min-h-[300px] resize-none p-3.5 rounded-2xl bg-white/80 dark:bg-[#04140E]/85 border border-slate-200/80 dark:border-emerald-400/20 font-mono text-xs leading-relaxed text-slate-800 dark:text-emerald-50 focus:outline-none focus:border-sky-400 dark:focus:border-emerald-400"
          />
        ) : fileKind === 'image' ? (
          /* IMAGE PREVIEW + INFO CARD */
          <div className="space-y-4">
            <div className="rounded-2xl overflow-hidden bg-slate-100/90 dark:bg-[#04140E] border border-slate-200/80 dark:border-emerald-400/20 flex items-center justify-center p-2">
              {node.dataUrl ? (
                <img
                  src={node.dataUrl}
                  alt={node.name}
                  referrerPolicy="no-referrer"
                  onLoad={(e) =>
                    setImgDims({
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight,
                    })
                  }
                  className="max-h-72 w-auto rounded-xl object-contain shadow-sm"
                />
              ) : (
                <div className="py-12 text-xs text-slate-400">No image preview available.</div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="samay-card rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-emerald-300/60">
                  Dimensions
                </div>
                <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5">
                  {imgDims ? `${imgDims.w} × ${imgDims.h} px` : 'Loading...'}
                </div>
              </div>
              <div className="samay-card rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-emerald-300/60">
                  File Size
                </div>
                <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-emerald-50 mt-0.5">
                  {formatBytes(node.sizeBytes)}
                </div>
              </div>
              <div className="samay-card rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-emerald-300/60">
                  MIME Type
                </div>
                <div className="font-mono text-slate-800 dark:text-emerald-100 mt-0.5 truncate">
                  {node.mimeType || 'image/*'}
                </div>
              </div>
              <div className="samay-card rounded-xl p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-emerald-300/60">
                  Updated
                </div>
                <div className="font-mono text-slate-800 dark:text-emerald-100 mt-0.5 truncate">
                  {updatedLabel}
                </div>
              </div>
            </div>
          </div>
        ) : fileKind === 'pdf' ? (
          /* PDF DOCUMENT PREVIEW + INFO CARD */
          <div className="space-y-3">
            <div className="samay-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-300 flex items-center justify-center font-mono text-xs font-bold shrink-0">
                  PDF
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-emerald-50 truncate">
                    {node.name}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-emerald-200/65">
                    Portable Document · {formatBytes(node.sizeBytes)} · {updatedLabel}
                  </div>
                </div>
              </div>
            </div>

            {pdfBlobUrl ? (
              <div className="rounded-2xl overflow-hidden border border-slate-200/80 dark:border-emerald-400/20 bg-white h-[310px]">
                <iframe
                  src={pdfBlobUrl}
                  title={`PDF preview of ${node.name}`}
                  className="w-full h-full border-0"
                />
              </div>
            ) : (
              <div className="samay-card rounded-2xl p-6 text-center text-xs text-slate-500 dark:text-emerald-200/70">
                PDF preview payload is unavailable. Click Download above to inspect locally.
              </div>
            )}
          </div>
        ) : fileKind === 'markdown' ? (
          /* MARKDOWN RENDERED PREVIEW + INFO BAR */
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-emerald-200/65 px-1">
              <span>
                {wordCount} words · ~{Math.max(1, Math.ceil(wordCount / 200))} min read
              </span>
              <span>{updatedLabel}</span>
            </div>
            <div className="rounded-2xl bg-white/85 dark:bg-[#051811]/80 border border-slate-200/80 dark:border-emerald-400/20 p-4">
              <MarkdownView content={editorContent || '*Empty markdown file.*'} />
            </div>
          </div>
        ) : fileKind === 'code' ? (
          /* CODE LINE-NUMBERED PREVIEW CARD */
          <div className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-emerald-200/65">
                {node.language || 'code'} · {lineList.length} lines ·{' '}
                {formatBytes(new TextEncoder().encode(editorContent).length)}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg samay-card text-[11px] font-medium text-slate-700 dark:text-emerald-100 cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-500" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <div className="rounded-2xl bg-[#071913] border border-emerald-400/20 overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-emerald-50">
              {lineList.map((line, idx) => (
                <div key={idx} className="flex gap-3">
                  <span className="select-none w-7 text-right text-emerald-400/40 tabular-nums shrink-0">
                    {idx + 1}
                  </span>
                  <span className="whitespace-pre">{line || ' '}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* PLAIN TEXT CARD */
          <div className="rounded-2xl bg-white/85 dark:bg-[#051811]/80 border border-slate-200/80 dark:border-emerald-400/20 p-4">
            <pre className="whitespace-pre-wrap font-mono text-xs text-slate-800 dark:text-emerald-50 leading-relaxed">
              {editorContent || 'Empty file.'}
            </pre>
          </div>
        )}
      </div>

      {/* Footer Actions: Add to My Website + Ask SAMAY + Save */}
      <div className="px-4 py-3 border-t border-slate-200/70 dark:border-emerald-400/15 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onPublishToWebsite(node)}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
            isPublishedToWebsite
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
              : 'bg-gradient-to-r from-[#0E3A5D] to-[#1D63DC] dark:from-emerald-500 dark:to-teal-400 text-white dark:text-emerald-950 shadow-sm'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{isPublishedToWebsite ? 'Published · Update' : 'Add to My Website'}</span>
        </button>

        <div className="flex items-center gap-2">
          {!isBinary && (
            <button
              type="button"
              onClick={onAskSamay}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:border-sky-400 whitespace-nowrap cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Ask SAMAY</span>
            </button>
          )}
          {mode === 'edit' && !isBinary && (
            <button
              type="button"
              disabled={saving}
              onClick={onSave}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save'}</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
