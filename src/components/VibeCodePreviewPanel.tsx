import { useMemo, useState } from 'react';
import {
  Code2,
  Eye,
  FileDiff,
  Monitor,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import type { VibeCodeProposedChange, VibeCodeRun, WorkspaceNode } from '../../shared/types';

interface VibeCodePreviewPanelProps {
  run: VibeCodeRun;
  existingFiles: WorkspaceNode[];
  mode: 'diff' | 'preview';
}

interface DiffLine {
  type: 'same' | 'add' | 'remove';
  oldNum: number | null;
  newNum: number | null;
  text: string;
}

function computeLineDiff(beforeText: string, afterText: string): {
  lines: DiffLine[];
  added: number;
  removed: number;
} {
  const before = beforeText ? beforeText.split('\n') : [];
  const after = afterText ? afterText.split('\n') : [];

  if (before.length === 0) {
    return {
      lines: after.map((text, idx) => ({
        type: 'add',
        oldNum: null,
        newNum: idx + 1,
        text,
      })),
      added: after.length,
      removed: 0,
    };
  }

  // Fast bounded LCS for responsive UI even on large files
  if (before.length * after.length > 90000) {
    const lines: DiffLine[] = [
      ...before.map((text, idx) => ({
        type: 'remove' as const,
        oldNum: idx + 1,
        newNum: null,
        text,
      })),
      ...after.map((text, idx) => ({
        type: 'add' as const,
        oldNum: null,
        newNum: idx + 1,
        text,
      })),
    ];
    return { lines, added: after.length, removed: before.length };
  }

  const m = before.length;
  const n = after.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] =
        before[i] === after[j]
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;

  while (i < m && j < n) {
    if (before[i] === after[j]) {
      lines.push({ type: 'same', oldNum: i + 1, newNum: j + 1, text: before[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'remove', oldNum: i + 1, newNum: null, text: before[i] });
      removed++;
      i++;
    } else {
      lines.push({ type: 'add', oldNum: null, newNum: j + 1, text: after[j] });
      added++;
      j++;
    }
  }

  while (i < m) {
    lines.push({ type: 'remove', oldNum: i + 1, newNum: null, text: before[i] });
    removed++;
    i++;
  }
  while (j < n) {
    lines.push({ type: 'add', oldNum: null, newNum: j + 1, text: after[j] });
    added++;
    j++;
  }

  return { lines, added, removed };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSandboxPreviewDocument(run: VibeCodeRun): {
  srcDoc: string;
  isInteractiveWeb: boolean;
  detectedType: string;
} {
  const changes = run.proposedChanges || [];
  const htmlFile = changes.find((c) => /\.html?$/i.test(c.path));
  const svgFile = changes.find((c) => /\.svg$/i.test(c.path));
  const cssFiles = changes.filter((c) => /\.css$/i.test(c.path));
  const jsFiles = changes.filter((c) => /\.(m?js)$/i.test(c.path));
  const jsxFiles = changes.filter((c) => /\.(tsx|jsx)$/i.test(c.path));

  const combinedCss = cssFiles.map((f) => f.content).join('\n\n');
  const combinedJs = jsFiles.map((f) => f.content).join('\n\n');

  if (htmlFile) {
    let html = htmlFile.content;
    if (combinedCss) {
      const styleTag = `<style>\n${combinedCss}\n</style>`;
      html = html.includes('</head>') ? html.replace('</head>', `${styleTag}\n</head>`) : `${styleTag}\n${html}`;
    }
    if (combinedJs) {
      const scriptTag = `<script>\n${combinedJs}\n</script>`;
      html = html.includes('</body>') ? html.replace('</body>', `${scriptTag}\n</body>`) : `${html}\n${scriptTag}`;
    }
    return { srcDoc: html, isInteractiveWeb: true, detectedType: 'HTML / CSS / JS Live Sandbox' };
  }

  if (svgFile) {
    const srcDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    html, body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0b1220; color: #e2e8f0; font-family: system-ui, sans-serif; padding: 24px; box-sizing: border-box; }
    svg { max-width: 100%; height: auto; }
  </style>
</head>
<body>${svgFile.content}</body>
</html>`;
    return { srcDoc, isInteractiveWeb: true, detectedType: 'SVG Live Canvas' };
  }

  if (combinedCss || combinedJs) {
    const srcDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(run.prompt.slice(0, 60))}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: Inter, system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; line-height: 1.5; }
    #app { max-width: 960px; margin: 0 auto; }
    #console-out { margin-top: 20px; background: #0f172a; color: #a7f3d0; padding: 14px; border-radius: 12px; font-family: ui-monospace, monospace; font-size: 12px; white-space: pre-wrap; }
    ${combinedCss}
  </style>
</head>
<body>
  <div id="app"></div>
  <div id="console-out" style="display:none"></div>
  <script>
    const out = document.getElementById('console-out');
    const appendLog = (prefix, args) => {
      out.style.display = 'block';
      out.textContent += prefix + args.map(a => typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a)).join(' ') + '\\n';
    };
    const origLog = console.log;
    console.log = (...args) => { origLog(...args); appendLog('› ', args); };
    window.addEventListener('error', (e) => appendLog('Error: ', [e.message]));
    try {
      ${combinedJs}
    } catch (err) {
      appendLog('Runtime error: ', [err && err.message ? err.message : err]);
    }
  </script>
</body>
</html>`;
    return { srcDoc, isInteractiveWeb: true, detectedType: 'CSS / JS Interactive Sandbox' };
  }

  // Structured sandbox blueprint preview for React/TSX & Backend stacks (Python, Java, Go, Rust, SQL)
  const stackLabel = (run.languageStack || (jsxFiles.length ? 'react' : 'code')).toUpperCase();
  const fileCards = changes
    .map(
      (c) => `
      <section class="card">
        <div class="card-head">
          <span class="file-path">${escapeHtml(c.path)}</span>
          <span class="badge">${escapeHtml(c.action.toUpperCase())} · ${c.content.split('\n').length} lines</span>
        </div>
        <p class="reason">${escapeHtml(c.reason)}</p>
        <pre><code>${escapeHtml(c.content.slice(0, 6000))}</code></pre>
      </section>`
    )
    .join('\n');

  const srcDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 20px; font-family: Inter, system-ui, -apple-system, sans-serif; background: #07131a; color: #e2e8f0; }
    .hero { border: 1px solid rgba(56, 189, 248, 0.25); background: rgba(15, 23, 42, 0.85); border-radius: 16px; padding: 18px; margin-bottom: 16px; }
    .eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #34d399; font-family: ui-monospace, monospace; }
    h1 { margin: 6px 0 8px; font-size: 18px; color: #f8fafc; }
    .summary { margin: 0; font-size: 13px; color: #94a3b8; line-height: 1.5; }
    .plan { margin: 12px 0 0; padding-left: 18px; font-size: 12px; color: #cbd5e1; }
    .card { border: 1px solid rgba(148, 163, 184, 0.18); background: #0b1724; border-radius: 14px; overflow: hidden; margin-bottom: 14px; }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; background: #0f2031; border-bottom: 1px solid rgba(148, 163, 184, 0.16); font-family: ui-monospace, monospace; font-size: 12px; }
    .file-path { font-weight: 700; color: #e2e8f0; }
    .badge { color: #34d399; font-size: 11px; }
    .reason { margin: 0; padding: 8px 14px; font-size: 12px; color: #94a3b8; border-bottom: 1px solid rgba(148, 163, 184, 0.1); }
    pre { margin: 0; padding: 14px; overflow-x: auto; font-size: 12px; line-height: 1.55; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #d1fae5; }
  </style>
</head>
<body>
  <div class="hero">
    <div class="eyebrow">${escapeHtml(stackLabel)} · ${escapeHtml(run.modelUsed)} · ${changes.length} File(s)</div>
    <h1>${escapeHtml(run.prompt)}</h1>
    <p class="summary">${escapeHtml(run.summary || 'Generated runnable implementation ready to apply or export as ZIP.')}</p>
    ${
      run.plan.length > 0
        ? `<ol class="plan">${run.plan.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>`
        : ''
    }
  </div>
  ${fileCards}
</body>
</html>`;

  return {
    srcDoc,
    isInteractiveWeb: false,
    detectedType: `${stackLabel} Module Blueprint Preview`,
  };
}

function findMatchingExistingFile(
  change: VibeCodeProposedChange,
  existingFiles: WorkspaceNode[]
): WorkspaceNode | undefined {
  if (change.fileId) {
    const byId = existingFiles.find((f) => f.id === change.fileId && f.kind === 'file');
    if (byId) return byId;
  }
  const cleanName = change.path.split('/').filter(Boolean).pop()?.toLowerCase();
  if (!cleanName) return undefined;
  return existingFiles.find((f) => f.kind === 'file' && f.name.toLowerCase() === cleanName);
}

export function VibeCodePreviewPanel({
  run,
  existingFiles,
  mode,
}: VibeCodePreviewPanelProps) {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);

  const diffs = useMemo(() => {
    return (run.proposedChanges || []).map((change) => {
      const match = findMatchingExistingFile(change, existingFiles);
      const diff = computeLineDiff(match?.content || '', change.content);
      return {
        change,
        existingName: match?.name || null,
        diff,
      };
    });
  }, [run.proposedChanges, existingFiles]);

  const previewDoc = useMemo(() => buildSandboxPreviewDocument(run), [run]);

  if (mode === 'diff') {
    return (
      <div className="space-y-3">
        {diffs.length === 0 ? (
          <div className="rounded-2xl samay-card p-6 text-center text-xs text-slate-500 dark:text-emerald-200/70">
            No proposed file changes to compare in this run.
          </div>
        ) : (
          diffs.map(({ change, existingName, diff }, idx) => (
            <div
              key={`${change.path}-${idx}`}
              className="rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 overflow-hidden bg-slate-950 text-slate-100"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-900/95 border-b border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <FileDiff className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="font-mono text-xs font-semibold truncate">
                    {change.path}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {existingName ? `vs ${existingName}` : 'NEW FILE'}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums shrink-0">
                  <span className="text-emerald-400">+{diff.added}</span>
                  <span className="text-rose-400">-{diff.removed}</span>
                </div>
              </div>

              <div className="max-h-80 overflow-auto font-mono text-[11px] leading-relaxed">
                {diff.lines.map((line, lIdx) => (
                  <div
                    key={lIdx}
                    className={`flex items-start px-3 py-0.5 whitespace-pre ${
                      line.type === 'add'
                        ? 'bg-emerald-500/15 text-emerald-200'
                        : line.type === 'remove'
                        ? 'bg-rose-500/15 text-rose-200'
                        : 'text-slate-300/80'
                    }`}
                  >
                    <span className="w-8 shrink-0 text-right pr-2 text-slate-500 select-none tabular-nums">
                      {line.oldNum ?? ''}
                    </span>
                    <span className="w-8 shrink-0 text-right pr-2 text-slate-500 select-none tabular-nums">
                      {line.newNum ?? ''}
                    </span>
                    <span className="w-4 shrink-0 select-none font-bold">
                      {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                    </span>
                    <span className="flex-1 break-all whitespace-pre-wrap">{line.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-emerald-200/80">
          {previewDoc.isInteractiveWeb ? (
            <Eye className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          ) : (
            <Code2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          )}
          <span className="font-medium">{previewDoc.detectedType}</span>
          <span className="text-[11px] text-slate-400 dark:text-emerald-300/60">
            · Sandboxed iframe
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg samay-card">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              title="Desktop viewport"
              aria-label="Desktop preview width"
              className={`px-2 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                  : 'text-slate-600 dark:text-emerald-200'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>Desktop</span>
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              title="Mobile viewport (390px)"
              aria-label="Mobile preview width"
              className={`px-2 py-1 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewport === 'mobile'
                  ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                  : 'text-slate-600 dark:text-emerald-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Mobile</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            title="Reload sandbox preview"
            aria-label="Reload sandbox preview"
            className="p-1.5 rounded-lg samay-card text-slate-600 dark:text-emerald-200 hover:text-slate-950 dark:hover:text-emerald-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 bg-slate-100/70 dark:bg-[#04110c] p-2 sm:p-3 flex justify-center overflow-x-auto">
        <iframe
          key={`${run.id}-${reloadNonce}`}
          title="Live Vibe Coding Preview"
          sandbox="allow-scripts"
          srcDoc={previewDoc.srcDoc}
          className={`bg-white rounded-xl border border-slate-200 dark:border-emerald-400/20 shadow-sm transition-all duration-200 h-[440px] ${
            viewport === 'mobile' ? 'w-[390px] max-w-full' : 'w-full'
          }`}
        />
      </div>
    </div>
  );
}
