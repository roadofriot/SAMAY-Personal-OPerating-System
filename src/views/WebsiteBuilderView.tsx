import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderKanban,
  Github,
  Globe,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Share2,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  SamayState,
  WebsiteConfig,
  WebsiteContentItem,
  WebsiteItemKind,
  WorkspaceNode,
} from '../../shared/types';
import { samayApi } from '../lib/api';
import { detectPreviewType } from '../components/FilePreviewPanel';
import { MarkdownView } from '../components/MarkdownView';
import {
  SocialSharePromoteStudio,
  type PromoSeedItem,
} from '../components/SocialSharePromoteStudio';

interface WebsiteBuilderViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const ACCENT_MAP: Record<
  WebsiteConfig['accentColor'],
  { label: string; gradient: string; badge: string }
> = {
  sapphire: {
    label: 'Sapphire',
    gradient: 'from-[#0E3A5D] via-[#1D63DC] to-[#38BDF8]',
    badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  emerald: {
    label: 'Emerald',
    gradient: 'from-[#065F46] via-[#10B981] to-[#34D399]',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
  violet: {
    label: 'Violet',
    gradient: 'from-[#4C1D95] via-[#7C3AED] to-[#A78BFA]',
    badge: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  },
  amber: {
    label: 'Amber',
    gradient: 'from-[#92400E] via-[#D97706] to-[#FBBF24]',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function WebsiteBuilderView({ state, onStateChange }: WebsiteBuilderViewProps) {
  const cfg = state.websiteConfig;
  const items = state.websiteItems || [];
  const profile = state.settings.userProfile;

  const [tab, setTab] = useState<'manage' | 'preview' | 'promote' | 'embed'>('manage');
  const [filterKind, setFilterKind] = useState<'all' | WebsiteItemKind>('all');
  const [inspectItem, setInspectItem] = useState<WebsiteContentItem | null>(null);
  const [promoSeed, setPromoSeed] = useState<PromoSeedItem | null>(null);

  const openPromoteForItem = (item: WebsiteContentItem) => {
    setPromoSeed({
      title: item.title,
      summary: item.summary,
      liveUrl: item.liveUrl,
      repoUrl: item.repoUrl,
      tags: item.tags,
    });
    setTab('promote');
  };

  // Site Identity Settings Form
  const [siteTitle, setSiteTitle] = useState(cfg.siteTitle);
  const [tagline, setTagline] = useState(cfg.tagline);
  const [heroIntro, setHeroIntro] = useState(cfg.heroIntro);
  const [accentColor, setAccentColor] = useState<WebsiteConfig['accentColor']>(cfg.accentColor);
  const [showSocials, setShowSocials] = useState(cfg.showSocials);
  const [showContactEmail, setShowContactEmail] = useState(cfg.showContactEmail);
  const [savingConfig, setSavingConfig] = useState(false);

  // Add New Project / Content Form
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<WebsiteItemKind>('project');
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [liveUrl, setLiveUrl] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [coverImageUrl, setCoverImageUrl] = useState('');
  const [tags, setTags] = useState('');
  const [featured, setFeatured] = useState(true);
  const [savingItem, setSavingItem] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const coverUploadRef = useRef<HTMLInputElement | null>(null);

  const workspaceFiles = useMemo(
    () => (state.files || []).filter((f) => f.kind === 'file'),
    [state.files]
  );

  const publishedItems = useMemo(() => items.filter((i) => i.published), [items]);

  const filteredPreviewItems = useMemo(() => {
    const base = publishedItems;
    if (filterKind === 'all') return base;
    return base.filter((i) => i.kind === filterKind);
  }, [publishedItems, filterKind]);

  const feedUrl = `${window.location.origin}/api/public/website-feed`;

  const embedSnippet = `<!-- SAMAY Live Projects & Content Widget -->
<div id="samay-portfolio-root"></div>
<script>
(async function () {
  const root = document.getElementById('samay-portfolio-root');
  if (!root) return;
  const res = await fetch('${feedUrl}');
  const data = await res.json();
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;font-family:system-ui,sans-serif;';
  for (const item of data.items || []) {
    const card = document.createElement('article');
    card.style.cssText = 'border:1px solid #e2e8f0;border-radius:16px;padding:18px;background:#fff;';
    const h = document.createElement('h3');
    h.textContent = item.title;
    h.style.cssText = 'margin:0 0 8px;font-size:16px;';
    const p = document.createElement('p');
    p.textContent = item.summary || '';
    p.style.cssText = 'margin:0 0 12px;font-size:13px;color:#475569;line-height:1.5;';
    card.append(h, p);
    if (item.liveUrl) {
      const a = document.createElement('a');
      a.href = item.liveUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = 'View Live ->';
      a.style.cssText = 'font-size:12px;font-weight:600;color:#1d4ed8;text-decoration:none;';
      card.append(a);
    }
    wrap.append(card);
  }
  root.replaceChildren(wrap);
})();
</script>`;

  const showToast = (k: 'ok' | 'err', text: string) => {
    setNotice({ kind: k, text });
    setTimeout(() => setNotice((prev) => (prev?.text === text ? null : prev)), 4000);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const { state: next } = await samayApi.updateWebsiteConfig({
        siteTitle,
        tagline,
        heroIntro,
        accentColor,
        showSocials,
        showContactEmail,
      });
      onStateChange(next);
      showToast('ok', 'Website identity settings saved.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed saving settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleCoverUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.8 * 1024 * 1024) {
      showToast('err', 'Cover image must be under 1.8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      if (res.startsWith('data:image/')) setCoverImageUrl(res);
    };
    reader.readAsDataURL(file);
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSavingItem(true);
    try {
      const { state: next } = await samayApi.createWebsiteItem({
        title: title.trim(),
        kind,
        summary: summary.trim(),
        body: body.trim() || undefined,
        liveUrl: liveUrl.trim() || undefined,
        repoUrl: repoUrl.trim() || undefined,
        coverImageUrl: coverImageUrl.trim() || undefined,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        featured,
        published: true,
      });
      onStateChange(next);
      setTitle('');
      setSummary('');
      setBody('');
      setLiveUrl('');
      setRepoUrl('');
      setCoverImageUrl('');
      setTags('');
      setShowAddForm(false);
      showToast('ok', `Added "${title.trim()}" to your website.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not add website content.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleQuickAddWorkspaceFile = async (file: WorkspaceNode) => {
    const pType = detectPreviewType(file);
    const mappedKind: WebsiteItemKind =
      pType === 'image'
        ? 'media'
        : pType === 'pdf'
        ? 'document'
        : pType === 'code'
        ? 'code'
        : 'article';

    try {
      const { state: next } = await samayApi.createWebsiteItem({
        title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
        kind: mappedKind,
        summary:
          pType === 'image'
            ? `Image uploaded from SAMAY Workspace (${file.name}).`
            : pType === 'pdf'
            ? `Document published from SAMAY Workspace (${file.name}).`
            : (file.content || '').replace(/^#+\s*/gm, '').trim().slice(0, 160) ||
              `Workspace file ${file.name}.`,
        body: file.content,
        coverImageUrl: pType === 'image' ? file.dataUrl : undefined,
        fileDataUrl: file.dataUrl,
        fileMimeType: file.mimeType,
        sourceFileId: file.id,
        tags: [pType, 'workspace'],
        featured: false,
        published: true,
      });
      onStateChange(next);
      showToast('ok', `Published "${file.name}" directly to your website.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed publishing workspace file.');
    }
  };

  const handleToggleItem = async (item: WebsiteContentItem, patch: Partial<WebsiteContentItem>) => {
    try {
      const { state: next } = await samayApi.updateWebsiteItem(item.id, patch);
      onStateChange(next);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      const { state: next } = await samayApi.deleteWebsiteItem(id);
      onStateChange(next);
      showToast('ok', 'Removed item from your website.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleDownloadStandaloneHtml = () => {
    const connectedSocials = cfg.showSocials
      ? state.socials.filter((s) => s.connected && s.url)
      : [];

    const cardsHtml = publishedItems
      .map((item) => {
        const tagBadges = item.tags
          .map(
            (t) =>
              `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:#eef2ff;color:#1e3a8a;font-size:11px;margin-right:6px;">${escapeHtml(
                t
              )}</span>`
          )
          .join('');
        const links = [
          item.liveUrl
            ? `<a href="${escapeHtml(
                item.liveUrl
              )}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:600;text-decoration:none;margin-right:14px;">Live Demo →</a>`
            : '',
          item.repoUrl
            ? `<a href="${escapeHtml(
                item.repoUrl
              )}" target="_blank" rel="noopener noreferrer" style="color:#0f172a;font-weight:600;text-decoration:none;">GitHub →</a>`
            : '',
        ].join('');
        return `<article style="background:#fff;border:1px solid #e2e8f0;border-radius:18px;padding:22px;display:flex;flex-direction:column;gap:10px;">
          <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#2563eb;">${escapeHtml(
            item.kind
          )}</div>
          <h2 style="margin:0;font-size:19px;color:#0f172a;">${escapeHtml(item.title)}</h2>
          <p style="margin:0;color:#475569;font-size:14px;line-height:1.6;">${escapeHtml(
            item.summary
          )}</p>
          <div>${tagBadges}</div>
          <div style="margin-top:6px;font-size:13px;">${links}</div>
        </article>`;
      })
      .join('\n');

    const socialLinksHtml = connectedSocials
      .map(
        (s) =>
          `<a href="${escapeHtml(
            s.url
          )}" target="_blank" rel="noopener noreferrer" style="padding:7px 14px;border-radius:999px;border:1px solid #cbd5e1;color:#0f172a;text-decoration:none;font-size:13px;">${escapeHtml(
            s.label
          )}</a>`
      )
      .join(' ');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${escapeHtml(cfg.siteTitle)}</title>
</head>
<body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;">
  <main style="max-width:960px;margin:0 auto;padding:48px 24px;">
    <header style="margin-bottom:40px;">
      <p style="margin:0 0 8px;font-size:13px;font-weight:700;color:#2563eb;text-transform:uppercase;letter-spacing:0.08em;">${escapeHtml(
        cfg.tagline
      )}</p>
      <h1 style="margin:0 0 14px;font-size:38px;letter-spacing:-0.02em;">${escapeHtml(
        cfg.siteTitle
      )}</h1>
      <p style="margin:0 0 20px;max-width:640px;font-size:16px;line-height:1.65;color:#475569;">${escapeHtml(
        cfg.heroIntro
      )}</p>
      <div style="display:flex;flex-wrap:wrap;gap:10px;">${socialLinksHtml}</div>
    </header>
    <section style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:18px;">
      ${cardsHtml}
    </section>
  </main>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-website.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('ok', 'Exported standalone my-website.html.');
  };

  const accent = ACCENT_MAP[cfg.accentColor] || ACCENT_MAP.sapphire;
  const connectedSocials = state.socials.filter((s) => s.connected && s.url);

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Header Bar */}
      <div className="samay-glass rounded-3xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#0E3A5D] dark:text-emerald-400" />
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-emerald-50">
              My Website — Projects & Content Publisher
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-emerald-200/70 mt-0.5">
            Add projects, portfolio pieces, or workspace files directly to your website, preview live, or embed anywhere.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap rounded-2xl p-1 samay-card">
            {(
              [
                { id: 'manage', label: 'Manage Content', icon: Layers },
                { id: 'preview', label: 'Live Preview', icon: Eye },
                { id: 'promote', label: 'Promote & Share', icon: Share2 },
                { id: 'embed', label: 'Embed & Export', icon: Code2 },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    tab === t.id
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-sm'
                      : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-950 dark:hover:text-emerald-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium flex items-center justify-between ${
            notice.kind === 'ok'
              ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25'
              : 'bg-rose-500/12 text-rose-700 dark:text-rose-200 border border-rose-500/25'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: MANAGE & ADD CONTENT */}
      {tab === 'manage' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Site Settings + Quick Workspace Import */}
          <div className="lg:col-span-4 space-y-5">
            <form onSubmit={handleSaveConfig} className="samay-glass rounded-3xl p-5 space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-emerald-50">
                <Sparkles className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Website Identity</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                  Website Title
                </label>
                <input
                  value={siteTitle}
                  onChange={(e) => setSiteTitle(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                  Tagline
                </label>
                <input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                  Hero Intro
                </label>
                <textarea
                  rows={3}
                  value={heroIntro}
                  onChange={(e) => setHeroIntro(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1.5">
                  Accent Theme
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(ACCENT_MAP) as Array<WebsiteConfig['accentColor']>).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAccentColor(key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        accentColor === key
                          ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 border-transparent'
                          : 'samay-card text-slate-700 dark:text-emerald-100'
                      }`}
                    >
                      {ACCENT_MAP[key].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 pt-1 text-xs text-slate-700 dark:text-emerald-100">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSocials}
                    onChange={(e) => setShowSocials(e.target.checked)}
                  />
                  <span>Show connected social media links</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showContactEmail}
                    onChange={(e) => setShowContactEmail(e.target.checked)}
                  />
                  <span>Show contact email on website</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingConfig}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-50 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingConfig ? 'Saving...' : 'Save Website Identity'}</span>
              </button>
            </form>

            {/* Direct Workspace Files -> Website Importer */}
            <div className="samay-glass rounded-3xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-emerald-50">
                  <FolderKanban className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
                  <span>Add From Workspace Files</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {workspaceFiles.length} files
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Click any uploaded image, PDF, Markdown doc, or code file to add it directly to your website:
              </p>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {workspaceFiles.map((file) => {
                  const alreadyAdded = items.some((i) => i.sourceFileId === file.id);
                  return (
                    <div
                      key={file.id}
                      className="flex items-center justify-between gap-2 rounded-xl samay-card px-3 py-2 text-xs"
                    >
                      <span className="truncate font-medium text-slate-800 dark:text-emerald-100">
                        {file.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleQuickAddWorkspaceFile(file)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer ${
                          alreadyAdded
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                        }`}
                      >
                        {alreadyAdded ? '+ Add Again' : '+ Add'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Add Project/Content + Published Items Manager */}
          <div className="lg:col-span-8 space-y-5">
            <div className="samay-glass rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                    Website Projects & Content ({items.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                    {publishedItems.length} published live ·{' '}
                    {items.length - publishedItems.length} drafts
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{showAddForm ? 'Close Form' : 'Add Project / Content'}</span>
                </button>
              </div>

              {showAddForm && (
                <form
                  onSubmit={handleCreateItem}
                  className="p-4 rounded-2xl samay-card space-y-3 border-sky-300/60 dark:border-emerald-400/35"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                        Project or Content Title
                      </label>
                      <input
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="e.g. Portfolio Redesign, AI Study Notes, Case Study"
                        className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                        Content Type
                      </label>
                      <select
                        value={kind}
                        onChange={(e) => setKind(e.target.value as WebsiteItemKind)}
                        className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                      >
                        <option value="project">Project</option>
                        <option value="article">Article / Blog</option>
                        <option value="media">Media / Gallery</option>
                        <option value="document">Document / PDF</option>
                        <option value="code">Code Showcase</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                      Short Description
                    </label>
                    <input
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="Brief highlight shown on your website card..."
                      className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                      Full Details (Markdown supported)
                    </label>
                    <textarea
                      rows={3}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder="Write project highlights, story, or embed notes in Markdown..."
                      className="w-full rounded-xl px-3 py-2 text-xs font-mono bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      value={liveUrl}
                      onChange={(e) => setLiveUrl(e.target.value)}
                      placeholder="Live Demo URL (https://...)"
                      className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                    <input
                      value={repoUrl}
                      onChange={(e) => setRepoUrl(e.target.value)}
                      placeholder="GitHub Repo URL (https://github.com/...)"
                      className="w-full rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={coverImageUrl}
                      onChange={(e) => setCoverImageUrl(e.target.value)}
                      placeholder="Cover Image URL (or upload image →)"
                      className="flex-1 min-w-[180px] rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                    <input
                      ref={coverUploadRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleCoverUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => coverUploadRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium samay-card cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Upload Cover</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <input
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                      placeholder="Tags (e.g. React, AI, Open Source)"
                      className="flex-1 min-w-[180px] rounded-xl px-3 py-2 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                    />
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-emerald-100 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={featured}
                        onChange={(e) => setFeatured(e.target.checked)}
                      />
                      <span>Featured</span>
                    </label>
                    <button
                      type="submit"
                      disabled={savingItem || !title.trim()}
                      className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-50 cursor-pointer"
                    >
                      {savingItem ? 'Publishing...' : 'Publish to Website'}
                    </button>
                  </div>
                </form>
              )}

              {/* Content List */}
              {items.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-emerald-200/70">
                  No website content yet. Click "Add Project / Content" or pick a file from your workspace!
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl p-4 samay-card flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        {item.coverImageUrl ? (
                          <img
                            src={item.coverImageUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-xl object-cover border border-slate-200 dark:border-emerald-400/25 shrink-0"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-xl bg-[#0E3A5D]/10 dark:bg-emerald-500/15 flex items-center justify-center shrink-0">
                            {item.kind === 'media' ? (
                              <ImageIcon className="w-6 h-6 text-[#0E3A5D] dark:text-emerald-300" />
                            ) : item.kind === 'code' ? (
                              <Code2 className="w-6 h-6 text-[#0E3A5D] dark:text-emerald-300" />
                            ) : (
                              <FileText className="w-6 h-6 text-[#0E3A5D] dark:text-emerald-300" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-semibold uppercase ${accent.badge}`}
                            >
                              {item.kind}
                            </span>
                            <h3 className="text-sm font-bold text-slate-900 dark:text-emerald-50 truncate">
                              {item.title}
                            </h3>
                            {!item.published && (
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-slate-200 dark:bg-emerald-950 text-slate-600 dark:text-emerald-200/70">
                                DRAFT
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 dark:text-emerald-200/75 line-clamp-2">
                            {item.summary}
                          </p>
                          {item.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {item.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900/5 dark:bg-emerald-400/10 text-slate-600 dark:text-emerald-200/80"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openPromoteForItem(item)}
                          title="Share & Promote on Social Media"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold samay-card text-[#0E3A5D] dark:text-emerald-300 hover:border-[#0E3A5D] dark:hover:border-emerald-400 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Promote</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleToggleItem(item, { featured: !item.featured })}
                          title={item.featured ? 'Unfeature' : 'Feature on website'}
                          className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            item.featured
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'text-slate-400 hover:bg-slate-200/50 dark:hover:bg-emerald-400/10'
                          }`}
                        >
                          <Star className={`w-4 h-4 ${item.featured ? 'fill-current' : ''}`} />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            void handleToggleItem(item, { published: !item.published })
                          }
                          title={item.published ? 'Move to Draft' : 'Publish Live'}
                          className="p-2 rounded-xl text-slate-500 dark:text-emerald-200/75 hover:bg-slate-200/50 dark:hover:bg-emerald-400/10 cursor-pointer"
                        >
                          {item.published ? (
                            <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <EyeOff className="w-4 h-4" />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDeleteItem(item.id)}
                          title="Delete item"
                          className="p-2 rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE WEBSITE PREVIEW */}
      {tab === 'preview' && (
        <div className="samay-glass rounded-3xl overflow-hidden shadow-xl">
          {/* Mock Browser Top Bar */}
          <div className="px-5 py-3 border-b border-slate-200/70 dark:border-emerald-400/15 bg-white/75 dark:bg-[#051811]/75 flex items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
            </div>
            <div className="px-4 py-1 rounded-full bg-slate-900/5 dark:bg-emerald-400/10 font-mono text-[11px] text-slate-600 dark:text-emerald-200/80 truncate">
              {profile.website || `https://${profile.handle || 'samay'}.site`}
            </div>
            <button
              type="button"
              onClick={handleDownloadStandaloneHtml}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D63DC] dark:text-emerald-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export HTML</span>
            </button>
          </div>

          {/* Live Portfolio Hero */}
          <div className="p-6 sm:p-10 space-y-10">
            <header className="flex flex-col md:flex-row items-start md:items-center gap-6">
              <img
                src={profile.avatarUrl || '/src/assets/images/avatar_samay_user_1795820807727.jpg'}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-20 h-20 rounded-3xl object-cover border-2 border-white dark:border-emerald-400/40 shadow-lg shrink-0"
              />
              <div className="space-y-2 max-w-2xl">
                <span
                  className={`inline-block px-3 py-1 rounded-full text-xs font-semibold bg-gradient-to-r ${accent.gradient} text-white`}
                >
                  {cfg.tagline}
                </span>
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-emerald-50">
                  {cfg.siteTitle}
                </h2>
                <p className="text-sm text-slate-600 dark:text-emerald-100/75 leading-relaxed">
                  {cfg.heroIntro}
                </p>

                {cfg.showSocials && connectedSocials.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    {connectedSocials.map((soc) => (
                      <a
                        key={soc.id}
                        href={soc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full samay-card text-xs font-medium text-slate-800 dark:text-emerald-100 hover:border-sky-400"
                      >
                        <span>{soc.label}</span>
                        <ExternalLink className="w-3 h-3 opacity-65" />
                      </a>
                    ))}
                    {cfg.showContactEmail && profile.email && (
                      <a
                        href={`mailto:${profile.email}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full samay-card text-xs font-medium text-slate-800 dark:text-emerald-100"
                      >
                        <span>{profile.email}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </header>

            {/* Category Filter Strip */}
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/70 dark:border-emerald-400/15 pb-4">
              {(['all', 'project', 'article', 'media', 'document', 'code'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterKind(k)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    filterKind === k
                      ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                      : 'samay-card text-slate-600 dark:text-emerald-200/75'
                  }`}
                >
                  {k === 'all' ? `All (${publishedItems.length})` : k}
                </button>
              ))}
            </div>

            {/* Live Showcase Grid */}
            {filteredPreviewItems.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-emerald-200/70 py-8 text-center">
                No published items in this category yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredPreviewItems.map((item) => (
                  <article
                    key={item.id}
                    className="samay-card rounded-3xl overflow-hidden flex flex-col justify-between hover:-translate-y-0.5 transition-transform"
                  >
                    <div>
                      {item.coverImageUrl && (
                        <div className="h-44 w-full overflow-hidden bg-slate-100 dark:bg-[#051811]">
                          <img
                            src={item.coverImageUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="p-5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase ${accent.badge}`}
                          >
                            {item.kind}
                          </span>
                          {item.featured && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-300">
                              <Star className="w-3 h-3 fill-current" />
                              <span>Featured</span>
                            </span>
                          )}
                        </div>
                        <h3 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                          {item.title}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-emerald-200/75 leading-relaxed">
                          {item.summary}
                        </p>
                        {item.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {item.tags.map((t) => (
                              <span
                                key={t}
                                className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-900/5 dark:bg-emerald-400/10 text-slate-600 dark:text-emerald-200/80"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="px-5 py-3.5 border-t border-slate-200/60 dark:border-emerald-400/12 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 text-xs font-semibold">
                        {item.liveUrl && (
                          <a
                            href={item.liveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#1D63DC] dark:text-emerald-300 hover:underline"
                          >
                            <span>Live</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {item.repoUrl && (
                          <a
                            href={item.repoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-slate-700 dark:text-emerald-100 hover:underline"
                          >
                            <Github className="w-3.5 h-3.5" />
                            <span>Code</span>
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => openPromoteForItem(item)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-emerald-200/80 hover:text-[#0E3A5D] dark:hover:text-emerald-300 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>Share</span>
                        </button>
                        {(item.body || item.fileDataUrl) && (
                          <button
                            type="button"
                            onClick={() => setInspectItem(item)}
                            className="text-xs font-semibold text-[#0E3A5D] dark:text-emerald-300 hover:underline cursor-pointer"
                          >
                            Read / View →
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SOCIAL MEDIA SHOWCASE & PROMOTE STUDIO */}
      {tab === 'promote' && (
        <SocialSharePromoteStudio state={state} initialItem={promoSeed} />
      )}

      {/* TAB 4: DIRECT EMBED & STANDALONE EXPORT */}
      {tab === 'embed' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="samay-glass rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
              1. Live JSON Feed API (Auto-Syncs Your Website)
            </h2>
            <p className="text-xs text-slate-600 dark:text-emerald-200/75 leading-relaxed">
              Whenever you add a project or publish a workspace file in SAMAY, this live endpoint
              updates automatically so your personal website stays in sync without redeploys:
            </p>
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-900/5 dark:bg-[#04140E] p-3">
              <code className="font-mono text-xs text-slate-800 dark:text-emerald-300 break-all">
                {feedUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('feed', feedUrl)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl samay-card text-xs font-semibold shrink-0 cursor-pointer"
              >
                {copiedKey === 'feed' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            </div>

            <div className="pt-2 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-2.5">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                2. Download Standalone HTML Website
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/75">
                Export your published projects, content, and social links into a ready-to-host{' '}
                <code className="font-mono">my-website.html</code> file (works on GitHub Pages,
                Netlify, or Vercel).
              </p>
              <button
                type="button"
                onClick={handleDownloadStandaloneHtml}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Download my-website.html</span>
              </button>
            </div>
          </div>

          <div className="samay-glass rounded-3xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-emerald-50">
                3. Drop-In Embed Snippet
              </h2>
              <button
                type="button"
                onClick={() => handleCopy('embed', embedSnippet)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl samay-card text-xs font-semibold cursor-pointer"
              >
                {copiedKey === 'embed' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Snippet</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-emerald-200/75">
              Paste this directly into any HTML page on your own domain to display your published
              SAMAY projects & content automatically:
            </p>
            <pre className="rounded-2xl bg-[#071913] border border-emerald-400/20 p-4 font-mono text-[11px] leading-relaxed text-emerald-100 overflow-x-auto max-h-72">
              {embedSnippet}
            </pre>
          </div>
        </div>
      )}

      {/* Full Content Reader Modal in Live Preview */}
      {inspectItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => setInspectItem(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[82vh] overflow-y-auto samay-glass rounded-3xl p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase ${accent.badge}`}
                >
                  {inspectItem.kind}
                </span>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-emerald-50 mt-1">
                  {inspectItem.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {inspectItem.coverImageUrl && (
              <img
                src={inspectItem.coverImageUrl}
                alt={inspectItem.title}
                referrerPolicy="no-referrer"
                className="w-full max-h-72 object-cover rounded-2xl border border-slate-200 dark:border-emerald-400/20"
              />
            )}

            {inspectItem.body && (
              <div className="rounded-2xl bg-white/80 dark:bg-[#051811]/80 border border-slate-200/80 dark:border-emerald-400/20 p-5">
                {inspectItem.kind === 'code' ? (
                  <pre className="font-mono text-xs overflow-x-auto text-slate-800 dark:text-emerald-100 whitespace-pre-wrap">
                    {inspectItem.body}
                  </pre>
                ) : (
                  <MarkdownView content={inspectItem.body} />
                )}
              </div>
            )}

            {inspectItem.fileDataUrl && inspectItem.fileMimeType === 'application/pdf' && (
              <div className="rounded-2xl p-4 samay-card flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-700 dark:text-emerald-100">
                  Attached PDF document ready to download.
                </span>
                <a
                  href={inspectItem.fileDataUrl}
                  download={`${inspectItem.title}.pdf`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
