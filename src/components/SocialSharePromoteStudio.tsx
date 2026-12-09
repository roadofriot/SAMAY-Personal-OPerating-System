import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Hash,
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Send,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type { SamayState, WebsiteConfig } from '../../shared/types';
import { samayApi } from '../lib/api';

export interface PromoSeedItem {
  title: string;
  summary: string;
  liveUrl?: string;
  repoUrl?: string;
  tags?: string[];
}

interface SocialSharePromoteStudioProps {
  state: SamayState;
  initialItem?: PromoSeedItem | null;
}

type PromoPlatform = 'x' | 'linkedin' | 'facebook' | 'instagram' | 'reddit' | 'whatsapp';
type PromoTone = 'founder' | 'technical' | 'storytelling' | 'bilingual';

interface ShareableSource {
  id: string;
  group: 'Website' | 'Project' | 'Vibe Build';
  title: string;
  summary: string;
  liveUrl: string;
  repoUrl: string;
  tags: string[];
}

const PLATFORMS: Array<{ id: PromoPlatform; label: string; limit?: number }> = [
  { id: 'x', label: 'X / Twitter', limit: 280 },
  { id: 'linkedin', label: 'LinkedIn', limit: 3000 },
  { id: 'facebook', label: 'Facebook', limit: 2000 },
  { id: 'instagram', label: 'Instagram / TikTok', limit: 2200 },
  { id: 'reddit', label: 'Reddit', limit: 1000 },
  { id: 'whatsapp', label: 'WhatsApp / Telegram', limit: 1200 },
];

const TONES: Array<{ id: PromoTone; label: string }> = [
  { id: 'founder', label: 'Founder Launch' },
  { id: 'technical', label: 'Technical Demo' },
  { id: 'storytelling', label: 'Storytelling' },
  { id: 'bilingual', label: 'Nepali + English' },
];

const QUICK_HASHTAGS = [
  '#BuildInPublic',
  '#AI',
  '#OpenSource',
  '#NepalTech',
  '#React',
  '#TypeScript',
  '#WebDev',
  '#SAMAY',
];

const CARD_PALETTES: Record<
  WebsiteConfig['accentColor'],
  { bg1: string; bg2: string; accent: string; soft: string; badgeClass: string }
> = {
  sapphire: {
    bg1: '#071B2E',
    bg2: '#0E3A5D',
    accent: '#38BDF8',
    soft: '#BAE6FD',
    badgeClass: 'from-[#071B2E] via-[#0E3A5D] to-[#1D63DC]',
  },
  emerald: {
    bg1: '#041C14',
    bg2: '#064E3B',
    accent: '#34D399',
    soft: '#A7F3D0',
    badgeClass: 'from-[#041C14] via-[#065F46] to-[#10B981]',
  },
  violet: {
    bg1: '#1E1038',
    bg2: '#4C1D95',
    accent: '#C4B5FD',
    soft: '#EDE9FE',
    badgeClass: 'from-[#1E1038] via-[#4C1D95] to-[#7C3AED]',
  },
  amber: {
    bg1: '#2A1405',
    bg2: '#78350F',
    accent: '#FBBF24',
    soft: '#FEF3C7',
    badgeClass: 'from-[#2A1405] via-[#92400E] to-[#D97706]',
  },
};

function normalizeTag(raw: string): string {
  const cleaned = raw.trim().replace(/^#+/, '').replace(/[^a-zA-Z0-9_\u0900-\u097F]/g, '');
  return cleaned ? `#${cleaned}` : '';
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth - 20) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(0, last.length - 3))}...`;
    }
  }
  return lines;
}

export function SocialSharePromoteStudio({
  state,
  initialItem,
}: SocialSharePromoteStudioProps) {
  const profile = state.settings.userProfile;
  const fallbackDemoUrl =
    profile.website?.trim() || (typeof window !== 'undefined' ? window.location.origin : '');

  const sources = useMemo<ShareableSource[]>(() => {
    const list: ShareableSource[] = [];
    for (const item of state.websiteItems || []) {
      list.push({
        id: `web:${item.id}`,
        group: 'Website',
        title: item.title,
        summary: item.summary,
        liveUrl: item.liveUrl || fallbackDemoUrl,
        repoUrl: item.repoUrl || '',
        tags: item.tags || [],
      });
    }
    for (const proj of state.projects || []) {
      list.push({
        id: `proj:${proj.id}`,
        group: 'Project',
        title: proj.name,
        summary: proj.summary || proj.goal,
        liveUrl: fallbackDemoUrl,
        repoUrl: proj.repoUrl || '',
        tags: proj.tags || [],
      });
    }
    for (const run of (state.vibeCodeRuns || []).slice(0, 6)) {
      list.push({
        id: `vibe:${run.id}`,
        group: 'Vibe Build',
        title: run.prompt.slice(0, 68),
        summary: run.summary || run.prompt,
        liveUrl: fallbackDemoUrl,
        repoUrl: '',
        tags: [run.languageStack || 'FullStack', 'AI', 'BuildInPublic'],
      });
    }
    return list;
  }, [state.websiteItems, state.projects, state.vibeCodeRuns, fallbackDemoUrl]);

  const firstDefault = initialItem || sources[0] || {
    title: state.websiteConfig.siteTitle || 'SAMAY Personal AI OS',
    summary:
      state.websiteConfig.heroIntro ||
      'Built an autonomous personal AI operating system with live voice, local WebGPU coding, and workspace automation.',
    liveUrl: fallbackDemoUrl,
    repoUrl: '',
    tags: ['AI', 'OpenSource', 'BuildInPublic'],
  };

  const [selectedSourceId, setSelectedSourceId] = useState<string>(
    initialItem ? 'custom' : sources[0]?.id || 'custom'
  );
  const [title, setTitle] = useState(firstDefault.title);
  const [summary, setSummary] = useState(firstDefault.summary);
  const [demoUrl, setDemoUrl] = useState(firstDefault.liveUrl || fallbackDemoUrl);
  const [repoUrl, setRepoUrl] = useState(firstDefault.repoUrl || '');

  const [platform, setPlatform] = useState<PromoPlatform>('linkedin');
  const [tone, setTone] = useState<PromoTone>('founder');
  const [headline, setHeadline] = useState(firstDefault.title);
  const [postText, setPostText] = useState(
    `Excited to share ${firstDefault.title} — ${firstDefault.summary}`
  );
  const [demoHighlights, setDemoHighlights] = useState<string[]>([
    'Built end-to-end inside SAMAY Workspace',
    'Live interactive preview & open architecture',
    'Ready for real-world demos and feedback',
  ]);
  const [ctaLine, setCtaLine] = useState('Try the live demo and share your feedback!');
  const [hashtags, setHashtags] = useState<string[]>(() => {
    const seeded = (firstDefault.tags || []).map(normalizeTag).filter(Boolean);
    return seeded.length > 0 ? Array.from(new Set(seeded)) : ['#BuildInPublic', '#AI', '#OpenSource'];
  });
  const [newTagInput, setNewTagInput] = useState('');

  const [includeDemoLink, setIncludeDemoLink] = useState(true);
  const [includeRepoLink, setIncludeRepoLink] = useState(true);
  const [includeHashtags, setIncludeHashtags] = useState(true);
  const [cardTheme, setCardTheme] = useState<WebsiteConfig['accentColor']>(
    state.websiteConfig.accentColor || 'sapphire'
  );

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!initialItem) return;
    setSelectedSourceId('custom');
    setTitle(initialItem.title);
    setHeadline(initialItem.title);
    setSummary(initialItem.summary);
    setDemoUrl(initialItem.liveUrl || fallbackDemoUrl);
    setRepoUrl(initialItem.repoUrl || '');
    const normalized = (initialItem.tags || []).map(normalizeTag).filter(Boolean);
    if (normalized.length > 0) {
      setHashtags(Array.from(new Set([...normalized, '#BuildInPublic'])));
    }
    setPostText(`Launching ${initialItem.title} — ${initialItem.summary}`);
  }, [initialItem, fallbackDemoUrl]);

  const handleSelectSource = (sourceId: string) => {
    setSelectedSourceId(sourceId);
    const found = sources.find((s) => s.id === sourceId);
    if (!found) return;
    setTitle(found.title);
    setHeadline(found.title);
    setSummary(found.summary);
    setDemoUrl(found.liveUrl || fallbackDemoUrl);
    setRepoUrl(found.repoUrl || '');
    const nextTags = found.tags.map(normalizeTag).filter(Boolean);
    setHashtags(
      nextTags.length > 0
        ? Array.from(new Set([...nextTags, '#BuildInPublic']))
        : ['#BuildInPublic', '#AI', '#OpenSource']
    );
    setPostText(`Check out ${found.title}: ${found.summary}`);
  };

  const handleAddTag = (raw: string) => {
    const tag = normalizeTag(raw);
    if (!tag) return;
    setHashtags((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
    setNewTagInput('');
  };

  const handleRemoveTag = (tag: string) => {
    setHashtags((prev) => prev.filter((t) => t !== tag));
  };

  const handleGenerateAiPost = async () => {
    if (!title.trim()) return;
    setGenerating(true);
    setErrorMsg(null);
    try {
      const result = await samayApi.generateSocialPost({
        title: title.trim(),
        summary: summary.trim(),
        platform,
        tone,
        demoUrl: demoUrl.trim() || undefined,
        repoUrl: repoUrl.trim() || undefined,
        tags: hashtags.map((h) => h.replace(/^#/, '')),
      });
      if (result.headline) setHeadline(result.headline);
      if (result.postText) setPostText(result.postText);
      if (result.ctaLine) setCtaLine(result.ctaLine);
      if (Array.isArray(result.demoHighlights) && result.demoHighlights.length > 0) {
        setDemoHighlights(result.demoHighlights.slice(0, 3));
      }
      if (Array.isArray(result.hashtags) && result.hashtags.length > 0) {
        const cleanTags = result.hashtags.map(normalizeTag).filter(Boolean);
        if (cleanTags.length > 0) {
          setHashtags(Array.from(new Set(cleanTags)));
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not generate promotional copy.');
    } finally {
      setGenerating(false);
    }
  };

  const composedShareText = useMemo(() => {
    const blocks: string[] = [postText.trim()];
    if (ctaLine.trim() && !postText.includes(ctaLine.trim())) {
      blocks.push(ctaLine.trim());
    }
    const links: string[] = [];
    if (includeDemoLink && demoUrl.trim()) links.push(`Demo: ${demoUrl.trim()}`);
    if (includeRepoLink && repoUrl.trim()) links.push(`Code: ${repoUrl.trim()}`);
    if (links.length > 0) blocks.push(links.join('\n'));
    if (includeHashtags && hashtags.length > 0) blocks.push(hashtags.join(' '));
    return blocks.filter(Boolean).join('\n\n');
  }, [postText, ctaLine, includeDemoLink, demoUrl, includeRepoLink, repoUrl, includeHashtags, hashtags]);

  const activePlatformMeta = PLATFORMS.find((p) => p.id === platform);
  const charCount = composedShareText.length;
  const isOverLimit = Boolean(activePlatformMeta?.limit && charCount > activePlatformMeta.limit);

  const primaryUrl = demoUrl.trim() || repoUrl.trim() || fallbackDemoUrl;
  const encodedText = encodeURIComponent(composedShareText);
  const encodedUrl = encodeURIComponent(primaryUrl);
  const encodedTitle = encodeURIComponent(headline.trim() || title.trim());

  const shareIntents = [
    {
      id: 'x',
      label: 'X / Twitter',
      href: `https://twitter.com/intent/tweet?text=${encodedText}`,
    },
    {
      id: 'linkedin',
      label: 'LinkedIn',
      href: `https://www.linkedin.com/feed/?shareActive=true&text=${encodedText}`,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}&quote=${encodedText}`,
    },
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/?text=${encodedText}`,
    },
    {
      id: 'telegram',
      label: 'Telegram',
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    },
    {
      id: 'reddit',
      label: 'Reddit',
      href: `https://www.reddit.com/submit?url=${encodedUrl}&title=${encodedTitle}`,
    },
    {
      id: 'threads',
      label: 'Threads',
      href: `https://www.threads.net/intent/post?text=${encodedText}`,
    },
    {
      id: 'email',
      label: 'Email',
      href: `mailto:?subject=${encodedTitle}&body=${encodedText}`,
    },
  ];

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
    } catch {
      setErrorMsg('Clipboard access was blocked by the browser.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: headline.trim() || title.trim(),
        text: composedShareText,
        url: primaryUrl || undefined,
      });
    } catch {
      // User cancelled native share sheet
    }
  };

  const handleDownloadPromoCard = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pal = CARD_PALETTES[cardTheme] || CARD_PALETTES.sapphire;

    // Gradient background
    const grad = ctx.createLinearGradient(0, 0, 1200, 630);
    grad.addColorStop(0, pal.bg1);
    grad.addColorStop(1, pal.bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1200, 630);

    // Subtle geometric grid lines
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let x = 80; x < 1200; x += 80) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 630);
      ctx.stroke();
    }
    for (let y = 80; y < 630; y += 80) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(1200, y);
      ctx.stroke();
    }

    // Accent bar
    ctx.fillStyle = pal.accent;
    ctx.fillRect(72, 64, 72, 6);

    // Eyebrow label
    ctx.fillStyle = pal.soft;
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.fillText(
      `${(profile.name || 'SAMAY').toUpperCase()}  ·  PROJECT SHOWCASE`,
      72,
      106
    );

    // Headline / Title
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 46px system-ui, -apple-system, sans-serif';
    const titleLines = wrapCanvasText(ctx, headline.trim() || title.trim(), 1050, 2);
    let cursorY = 172;
    for (const line of titleLines) {
      ctx.fillText(line, 72, cursorY);
      cursorY += 56;
    }

    // Summary
    ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
    ctx.font = '400 24px system-ui, -apple-system, sans-serif';
    const summaryLines = wrapCanvasText(ctx, summary.trim(), 1050, 3);
    cursorY += 12;
    for (const line of summaryLines) {
      ctx.fillText(line, 72, cursorY);
      cursorY += 34;
    }

    // Demo highlights
    cursorY = Math.max(cursorY + 24, 360);
    ctx.fillStyle = pal.soft;
    ctx.font = '600 20px system-ui, -apple-system, sans-serif';
    for (const hl of demoHighlights.slice(0, 3)) {
      const cleanHl = hl.trim();
      if (!cleanHl) continue;
      ctx.fillStyle = pal.accent;
      ctx.fillText('▸', 72, cursorY);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(cleanHl.slice(0, 86), 98, cursorY);
      cursorY += 34;
    }

    // Footer divider
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(72, 530);
    ctx.lineTo(1128, 530);
    ctx.stroke();

    // Footer hashtags & URL
    ctx.fillStyle = pal.accent;
    ctx.font = '600 18px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(hashtags.slice(0, 5).join('  '), 72, 574);

    ctx.fillStyle = 'rgba(255,255,255,0.82)';
    ctx.font = '500 18px ui-monospace, SFMono-Regular, monospace';
    const displayUrl = (demoUrl || repoUrl || fallbackDemoUrl)
      .replace(/^https?:\/\//, '')
      .slice(0, 44);
    const urlWidth = ctx.measureText(displayUrl).width;
    ctx.fillText(displayUrl, 1128 - urlWidth, 574);

    const slug = (title || 'samay-project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${slug || 'samay-project'}-promo-card.png`;
    a.click();
  };

  const connectedSocials = (state.socials || []).filter((s) => s.connected && s.url);
  const palette = CARD_PALETTES[cardTheme] || CARD_PALETTES.sapphire;
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* LEFT COLUMN: SOURCE + AI COMPOSER + HASHTAGS */}
      <div className="lg:col-span-7 space-y-5">
        {/* 1. Select Project / Work & Links */}
        <section className="samay-glass rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                1. Choose Project or Work to Showcase
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Pick any SAMAY project, website item, or Vibe Coding build and customize its links.
              </p>
            </div>
            {sources.length > 0 && (
              <select
                value={selectedSourceId}
                onChange={(e) => handleSelectSource(e.target.value)}
                className="rounded-xl px-3 py-1.5 text-xs font-medium bg-white/90 dark:bg-[#051811] border border-slate-200/80 dark:border-emerald-400/20 text-slate-800 dark:text-emerald-100 max-w-[240px]"
              >
                <option value="custom">Custom / Manual Entry</option>
                {sources.map((src) => (
                  <option key={src.id} value={src.id}>
                    [{src.group}] {src.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Project / Work Title
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. SAMAY Personal AI OS"
                className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                What You Built (Summary for AI & Promo Card)
              </label>
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Describe what makes this project useful, fast, or innovative..."
                className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                <Link2 className="w-3 h-3" />
                <span>Live Demo / Website Link</span>
              </label>
              <input
                value={demoUrl}
                onChange={(e) => setDemoUrl(e.target.value)}
                placeholder="https://your-demo-link.com"
                className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div>
              <label className="flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                <ExternalLink className="w-3 h-3" />
                <span>GitHub / Source Link (Optional)</span>
              </label>
              <input
                value={repoUrl}
                onChange={(e) => setRepoUrl(e.target.value)}
                placeholder="https://github.com/username/project"
                className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 2. AI Post Generator & Composer */}
        <section className="samay-glass rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
              2. AI Social Copy & Hashtag Studio
            </h2>
            <button
              type="button"
              onClick={() => void handleGenerateAiPost()}
              disabled={generating || !title.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{generating ? 'Drafting...' : 'Generate with AI'}</span>
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl px-3 py-2 text-xs bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Platform + Tone Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Target Platform Style
              </label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as PromoPlatform)}
                className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50"
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Voice & Tone
              </label>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as PromoTone)}
                className="w-full rounded-xl px-3 py-2 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50"
              >
                {TONES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Post Composer */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-emerald-200/75">
                Promotional Post Copy
              </label>
              <span
                className={`font-mono text-[11px] ${
                  isOverLimit
                    ? 'text-rose-600 dark:text-rose-300 font-semibold'
                    : 'text-slate-500 dark:text-emerald-200/65'
                }`}
              >
                {charCount}
                {activePlatformMeta?.limit ? ` / ${activePlatformMeta.limit}` : ''} chars
              </span>
            </div>
            <textarea
              rows={5}
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              className="w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed bg-white/90 dark:bg-[#051811]/90 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
            />
          </div>

          {/* Interactive Hashtags */}
          <div className="space-y-2.5 pt-1 border-t border-slate-200/70 dark:border-emerald-400/15">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-emerald-100">
                <Hash className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Hashtags</span>
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag(newTagInput);
                    }
                  }}
                  placeholder="Add #hashtag"
                  className="w-32 sm:w-40 rounded-lg px-2.5 py-1 text-xs bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddTag(newTagInput)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold samay-card text-slate-800 dark:text-emerald-100 cursor-pointer"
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-mono text-[11px] bg-[#0E3A5D]/8 dark:bg-emerald-500/15 text-[#0E3A5D] dark:text-emerald-200"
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

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-emerald-200/65">
              <span>Quick add:</span>
              {QUICK_HASHTAGS.filter((t) => !hashtags.includes(t)).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleAddTag(tag)}
                  className="px-2 py-0.5 rounded-md border border-slate-200/80 dark:border-emerald-400/20 hover:border-[#0E3A5D] dark:hover:border-emerald-400 text-slate-600 dark:text-emerald-200/80 font-mono transition-colors cursor-pointer"
                >
                  +{tag}
                </button>
              ))}
            </div>

            {/* Include Toggles */}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-700 dark:text-emerald-100">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDemoLink}
                  onChange={(e) => setIncludeDemoLink(e.target.checked)}
                />
                <span>Include Demo Link</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRepoLink}
                  onChange={(e) => setIncludeRepoLink(e.target.checked)}
                />
                <span>Include Code Link</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHashtags}
                  onChange={(e) => setIncludeHashtags(e.target.checked)}
                />
                <span>Include Hashtags</span>
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: LIVE PROMO CARD + ONE-CLICK SHARE */}
      <div className="lg:col-span-5 space-y-5">
        {/* 3. Visual Promo Card (1200x630 PNG) */}
        <section className="samay-glass rounded-3xl p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Visual Demo Card (1200×630)
              </h2>
            </div>

            <div className="flex items-center gap-1">
              {(['sapphire', 'emerald', 'violet', 'amber'] as const).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setCardTheme(color)}
                  title={`Theme: ${color}`}
                  className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                    cardTheme === color
                      ? 'scale-110 border-slate-900 dark:border-white'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: CARD_PALETTES[color].bg2 }}
                />
              ))}
            </div>
          </div>

          {/* Live Card Preview */}
          <div
            className={`rounded-2xl p-5 text-white bg-gradient-to-br ${palette.badgeClass} border border-white/15 shadow-lg space-y-3`}
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono tracking-wider uppercase text-white/75">
              <span>{profile.name || 'SAMAY'} · PROJECT SHOWCASE</span>
              <span>{profile.handle ? `@${profile.handle}` : 'LIVE DEMO'}</span>
            </div>

            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-bold leading-snug text-white">
                {headline.trim() || title.trim() || 'Untitled Project'}
              </h3>
              <p className="text-xs text-white/85 leading-relaxed line-clamp-3">
                {summary.trim()}
              </p>
            </div>

            {demoHighlights.length > 0 && (
              <ul className="space-y-1 pt-1">
                {demoHighlights.slice(0, 3).map((hl, idx) => (
                  <li key={idx} className="text-[11px] text-white/90 flex items-start gap-1.5">
                    <span className="text-sky-300 font-bold">▸</span>
                    <span className="line-clamp-1">{hl}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="pt-2.5 border-t border-white/15 flex items-center justify-between gap-2 font-mono text-[10px]">
              <span className="text-sky-200 truncate">{hashtags.slice(0, 4).join(' ')}</span>
              <span className="text-white/75 truncate shrink-0 max-w-[45%]">
                {(demoUrl || repoUrl || fallbackDemoUrl).replace(/^https?:\/\//, '')}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadPromoCard}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download Promo Card (PNG)</span>
          </button>
        </section>

        {/* 4. One-Click Share Everywhere */}
        <section className="samay-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Share & Promote Everywhere
              </h2>
            </div>
            {canNativeShare && (
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold samay-card text-[#0E3A5D] dark:text-emerald-200 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>System Share</span>
              </button>
            )}
          </div>

          {/* Copy Actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCopy('full', composedShareText)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold samay-card text-slate-900 dark:text-emerald-50 cursor-pointer whitespace-nowrap"
            >
              {copiedKey === 'full' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Post Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Full Post</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'tags',
                  [demoUrl.trim(), repoUrl.trim(), hashtags.join(' ')].filter(Boolean).join('\n')
                )
              }
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold samay-card text-slate-900 dark:text-emerald-50 cursor-pointer whitespace-nowrap"
            >
              {copiedKey === 'tags' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Copied Links</span>
                </>
              ) : (
                <>
                  <Hash className="w-3.5 h-3.5" />
                  <span>Copy Links & Tags</span>
                </>
              )}
            </button>
          </div>

          {/* Direct Platform Share Links (Zero window.open — standard external anchor intents) */}
          <div className="grid grid-cols-2 gap-2">
            {shareIntents.map((intent) => (
              <a
                key={intent.id}
                href={intent.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl samay-card text-xs font-semibold text-slate-800 dark:text-emerald-100 hover:border-[#0E3A5D] dark:hover:border-emerald-400 transition-colors"
              >
                <span className="truncate">{intent.label}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-60 shrink-0" />
              </a>
            ))}
          </div>

          {/* Connected Social Profiles Quick Launch */}
          {connectedSocials.length > 0 && (
            <div className="pt-3 border-t border-slate-200/70 dark:border-emerald-400/15 space-y-2">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-emerald-200/75">
                Your Connected Profiles
              </div>
              <div className="flex flex-wrap gap-2">
                {connectedSocials.map((soc) => (
                  <a
                    key={soc.id}
                    href={soc.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg samay-card text-[11px] font-medium text-slate-700 dark:text-emerald-100 hover:border-[#0E3A5D] dark:hover:border-emerald-400"
                  >
                    <span>{soc.label}</span>
                    <ExternalLink className="w-3 h-3 opacity-60" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
