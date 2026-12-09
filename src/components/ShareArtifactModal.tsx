import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Hash,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Share2,
  X,
} from 'lucide-react';
import type { SamayState, SharedArtifact } from '../../shared/types';
import { samayApi } from '../lib/api';
import { MarkdownView } from './MarkdownView';

export interface ShareSourcePayload {
  sourceType: SharedArtifact['sourceType'];
  sourceId: string;
  title: string;
  summary: string;
  rawContent?: string;
  tags?: string[];
  demoUrl?: string;
  repoUrl?: string;
  metadata?: SharedArtifact['metadata'];
}

interface ShareArtifactModalProps {
  open: boolean;
  source: ShareSourcePayload | null;
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onClose: () => void;
}

const SUGGESTED_TAGS = [
  '#BuildInPublic',
  '#AI',
  '#OpenSource',
  '#VibeCoding',
  '#Research',
  '#TypeScript',
  '#SAMAY',
];

function normalizeTag(raw: string): string {
  const clean = raw.trim().replace(/^#+/, '').replace(/[^a-zA-Z0-9_\u0900-\u097F]/g, '');
  return clean ? `#${clean}` : '';
}

export function ShareArtifactModal({
  open,
  source,
  state,
  onStateChange,
  onClose,
}: ShareArtifactModalProps) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState('');
  const [socialSnippet, setSocialSnippet] = useState('');
  const [markdownSummary, setMarkdownSummary] = useState('');
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [newTag, setNewTag] = useState('');
  const [mdTab, setMdTab] = useState<'preview' | 'raw'>('preview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const existingShare = useMemo(() => {
    if (!source) return null;
    return (
      (state.sharedArtifacts || []).find(
        (s) => s.sourceType === source.sourceType && s.sourceId === source.sourceId
      ) || null
    );
  }, [source, state.sharedArtifacts]);

  const generateShareLink = async (payload: ShareSourcePayload) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const { share, publicUrl: generatedUrl, state: next } =
        await samayApi.createShareArtifact(payload);
      onStateChange(next);
      setPublicUrl(generatedUrl);
      setSocialSnippet(share.socialSnippet);
      setMarkdownSummary(share.markdownSummary);
      setHashtags(share.hashtags.map((h) => normalizeTag(h)).filter(Boolean));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate public share link.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !source) return;
    setErrorMsg(null);
    setCopiedKey(null);
    setMdTab('preview');

    if (existingShare) {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      setPublicUrl(`${origin}/share/${existingShare.slug}`);
      setSocialSnippet(existingShare.socialSnippet);
      setMarkdownSummary(existingShare.markdownSummary);
      setHashtags(existingShare.hashtags.map((h) => normalizeTag(h)).filter(Boolean));
      return;
    }

    void generateShareLink(source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, source?.sourceId, source?.sourceType]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !source) return null;

  const fullSocialPost = [
    socialSnippet.trim() || source.title,
    publicUrl ? publicUrl : '',
    hashtags.join(' '),
  ]
    .filter(Boolean)
    .join('\n\n');

  const fullMarkdownWithLink = markdownSummary.includes(publicUrl) || !publicUrl
    ? markdownSummary
    : `${markdownSummary}\n\nPublic link: ${publicUrl}\n\n${hashtags.join(' ')}`;

  const encodedPost = encodeURIComponent(fullSocialPost);
  const encodedUrl = encodeURIComponent(publicUrl || window.location.origin);
  const encodedTitle = encodeURIComponent(source.title);

  const twitterHref = `https://twitter.com/intent/tweet?text=${encodedPost}`;
  const linkedinHref = `https://www.linkedin.com/feed/?shareActive=true&text=${encodedPost}`;
  const facebookHref = `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedPost}`;
  const whatsappHref = `https://wa.me/?text=${encodedPost}`;
  const telegramHref = `https://t.me/share/url?url=${encodedUrl}&text=${encodedPost}`;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      setErrorMsg('Clipboard access was blocked by the browser.');
    }
  };

  const handleAddTag = (raw: string) => {
    const tag = normalizeTag(raw);
    if (!tag) return;
    setHashtags((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
    setNewTag('');
  };

  const handleRemoveTag = (tag: string) => {
    setHashtags((prev) => prev.filter((t) => t !== tag));
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: source.title,
        text: fullSocialPost,
        url: publicUrl || undefined,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const kindLabel =
    source.sourceType === 'vibe-code'
      ? 'Vibe Coding Build'
      : source.sourceType === 'research'
      ? 'Grounded Research Report'
      : 'Project Showcase';

  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Share ${source.title}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-3xl border border-slate-200 dark:border-emerald-400/25 bg-white dark:bg-[#071D15] shadow-2xl p-5 sm:p-6 space-y-5"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-emerald-400/15">
          <div className="min-w-0 space-y-1">
            <div className="text-xs text-slate-500 dark:text-emerald-200/70">
              {kindLabel} · Share to Social
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-emerald-50 truncate">
              {source.title}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void generateShareLink(source)}
              title="Regenerate public link & AI summary"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-emerald-400/20 text-xs font-medium text-slate-700 dark:text-emerald-100 hover:border-[#0E3A5D] dark:hover:border-emerald-400 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Regenerate</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Share dialog"
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-800 dark:hover:text-emerald-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#0E3A5D] dark:text-emerald-400" />
            <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
              Creating public URL, Markdown summary & hashtags...
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-200/70 max-w-sm">
              SAMAY is publishing a shareable showcase page and formatting a social-ready summary.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {errorMsg && (
              <div className="rounded-xl px-3.5 py-2.5 text-xs bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* 1. Public Shareable URL */}
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-emerald-100">
                <Link2 className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Public Share URL</span>
              </label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  readOnly
                  value={publicUrl}
                  aria-label="Generated public share URL"
                  className="flex-1 min-w-0 rounded-xl px-3 py-2 font-mono text-xs bg-slate-50 dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-800 dark:text-emerald-200 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy('link', publicUrl)}
                  disabled={!publicUrl}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === 'link' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>
                {publicUrl && (
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-emerald-400/25 text-slate-700 dark:text-emerald-100 hover:border-[#0E3A5D] dark:hover:border-emerald-400 whitespace-nowrap shrink-0"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>

            {/* 2. Primary Share-to-Social Buttons (Twitter, LinkedIn, Copy Link + Extra Networks) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-emerald-100">
                  <Share2 className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                  <span>Share to Social Platforms</span>
                </span>
                {canNativeShare && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D63DC] dark:text-emerald-300 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>System Share</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <a
                  href={twitterHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <span>Share on Twitter / X</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                </a>

                <a
                  href={linkedinHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0A66C2] text-white hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <span>Share on LinkedIn</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                </a>

                <button
                  type="button"
                  onClick={() => void handleCopy('post', fullSocialPost)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-emerald-400/25 text-slate-800 dark:text-emerald-100 hover:border-[#0E3A5D] dark:hover:border-emerald-400 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'post' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Post Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Social Post</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-emerald-200/80 pt-0.5">
                <span className="text-slate-400">More:</span>
                <a
                  href={facebookHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-[#0E3A5D] dark:hover:text-emerald-300 hover:underline whitespace-nowrap"
                >
                  <span>Facebook</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <span aria-hidden="true" className="text-slate-300 dark:text-emerald-800">·</span>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-[#0E3A5D] dark:hover:text-emerald-300 hover:underline whitespace-nowrap"
                >
                  <span>WhatsApp</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <span aria-hidden="true" className="text-slate-300 dark:text-emerald-800">·</span>
                <a
                  href={telegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-[#0E3A5D] dark:hover:text-emerald-300 hover:underline whitespace-nowrap"
                >
                  <span>Telegram</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <span aria-hidden="true" className="text-slate-300 dark:text-emerald-800">·</span>
                <a
                  href={`mailto:?subject=${encodedTitle}&body=${encodedPost}`}
                  className="inline-flex items-center gap-1 hover:text-[#0E3A5D] dark:hover:text-emerald-300 hover:underline whitespace-nowrap"
                >
                  <span>Email</span>
                </a>
              </div>
            </div>

            {/* 3. Social Pitch + Interactive Hashtags */}
            <div className="space-y-3 pt-4 border-t border-slate-200/80 dark:border-emerald-400/15">
              <div className="space-y-1">
                <label className="block text-xs font-semibold text-slate-800 dark:text-emerald-100">
                  Social Post Caption
                </label>
                <textarea
                  rows={2}
                  value={socialSnippet}
                  onChange={(e) => setSocialSnippet(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs leading-relaxed bg-slate-50 dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-emerald-100">
                    <Hash className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                    <span>Hashtags</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddTag(newTag);
                        }
                      }}
                      placeholder="Add #hashtag"
                      className="w-32 rounded-lg px-2.5 py-1 text-xs bg-slate-50 dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTag(newTag)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-emerald-400/25 text-slate-700 dark:text-emerald-100 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>
                </div>

                {hashtags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {hashtags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-mono text-[11px] bg-slate-100 dark:bg-emerald-500/15 text-[#0E3A5D] dark:text-emerald-200"
                      >
                        <span>{tag}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(tag)}
                          aria-label={`Remove ${tag}`}
                          className="opacity-65 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                  <span>Quick add:</span>
                  {SUGGESTED_TAGS.filter((t) => !hashtags.includes(t)).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleAddTag(tag)}
                      className="font-mono hover:text-[#0E3A5D] dark:hover:text-emerald-300 hover:underline cursor-pointer"
                    >
                      +{tag}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 4. Formatted Markdown Summary */}
            <div className="space-y-2.5 pt-4 border-t border-slate-200/80 dark:border-emerald-400/15">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-emerald-100">
                  <FileText className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                  <span>Formatted Markdown Summary</span>
                </span>
                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-[#051811] border border-slate-200/70 dark:border-emerald-400/15">
                    <button
                      type="button"
                      onClick={() => setMdTab('preview')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        mdTab === 'preview'
                          ? 'bg-white dark:bg-emerald-500/20 text-slate-900 dark:text-emerald-50 shadow-xs'
                          : 'text-slate-500 dark:text-emerald-200/70'
                      }`}
                    >
                      <Eye className="w-3 h-3" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMdTab('raw')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                        mdTab === 'raw'
                          ? 'bg-white dark:bg-emerald-500/20 text-slate-900 dark:text-emerald-50 shadow-xs'
                          : 'text-slate-500 dark:text-emerald-200/70'
                      }`}
                    >
                      <span>Edit Raw</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopy('md', fullMarkdownWithLink)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-emerald-400/25 text-slate-700 dark:text-emerald-100 hover:border-[#0E3A5D] dark:hover:border-emerald-400 whitespace-nowrap cursor-pointer"
                  >
                    {copiedKey === 'md' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500" />
                        <span>Copied MD</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Markdown</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {mdTab === 'preview' ? (
                <div className="rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 bg-slate-50/70 dark:bg-[#051811]/70 p-4 text-xs max-h-56 overflow-y-auto">
                  <MarkdownView content={markdownSummary} />
                </div>
              ) : (
                <textarea
                  rows={7}
                  value={markdownSummary}
                  onChange={(e) => setMarkdownSummary(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 bg-slate-50 dark:bg-[#051811] p-3.5 font-mono text-xs leading-relaxed text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
