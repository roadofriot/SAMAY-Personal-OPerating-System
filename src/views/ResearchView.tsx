import { useState } from 'react';
import { Download, ExternalLink, FlaskConical, Loader2, Share2 } from 'lucide-react';
import type { ResearchReport, SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';
import { MarkdownView } from '../components/MarkdownView';
import { ShareArtifactModal, type ShareSourcePayload } from '../components/ShareArtifactModal';

interface ResearchViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const SAMPLE_QUESTIONS = [
  'What is the empirical evidence comparing adaptive AI tutoring systems versus traditional instruction in higher education?',
  'How does Model Context Protocol (MCP) security compare to traditional OAuth plugin architectures for desktop agents?',
  'What are the measured trade-offs between PostgreSQL pgvector and dedicated vector databases for personal AI memory?',
];

export function ResearchView({ state, onStateChange }: ResearchViewProps) {
  const [question, setQuestion] = useState('');
  const [scope, setScope] = useState('');
  const [urlsText, setUrlsText] = useState('');
  const [citationStyle, setCitationStyle] = useState<'APA 7' | 'IEEE' | 'Markdown'>('APA 7');
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeReportId, setActiveReportId] = useState<string | null>(
    state.researchReports[0]?.id ?? null
  );
  const [shareTarget, setShareTarget] = useState<ShareSourcePayload | null>(null);

  const openShareReport = (report: ResearchReport) => {
    const citationsBlock = report.citations
      .slice(0, 6)
      .map((c) => `- ${c.title} (${c.uri})`)
      .join('\n');
    setShareTarget({
      sourceType: 'research',
      sourceId: report.id,
      title: report.question,
      summary: report.executiveSummary || report.scope || report.question,
      rawContent: `${report.markdownBody.slice(0, 2800)}\n\nVerified Sources (${report.citations.length}):\n${citationsBlock}`,
      tags: ['AIResearch', report.citationStyle.replace(/\s+/g, ''), 'EvidenceBased', 'SAMAY'],
      metadata: {
        modelUsed: report.modelUsed,
        citationStyle: report.citationStyle,
        citationCount: report.citations.length,
      },
    });
  };

  const activeReport: ResearchReport | undefined =
    state.researchReports.find((r) => r.id === activeReportId) ??
    state.researchReports[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || running) return;
    setRunning(true);
    setErrorMsg(null);
    try {
      const urls = urlsText
        .split(/[\n,\s]+/)
        .map((u) => u.trim())
        .filter((u) => /^https?:\/\//i.test(u));

      const { report, state: next } = await samayApi.runResearch({
        question: question.trim(),
        scope: scope.trim(),
        citationStyle,
        urls,
      });
      onStateChange(next);
      setActiveReportId(report.id);
      setQuestion('');
      setScope('');
      setUrlsText('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Research synthesis failed.');
    } finally {
      setRunning(false);
    }
  };

  const exportMarkdown = (report: ResearchReport) => {
    const content = [
      `# ${report.question}`,
      ``,
      `- Scope: ${report.scope}`,
      `- Citation Style: ${report.citationStyle}`,
      `- Verification: ${report.verificationStatus}`,
      `- Generated: ${new Date(report.createdAt).toLocaleString()}`,
      ``,
      report.markdownBody,
      ``,
      `## Verified Grounding URLs`,
      ...report.citations.map((c) => `- [${c.title}](${c.uri})`),
    ].join('\n');

    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `samay-research-${report.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
          Research Workbench
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-2xl">
          Dedicated scientific and technical synthesis powered by live Google Search grounding and URL inspection. SAMAY separates retrieved evidence from inference and never fabricates citations.
        </p>
      </div>

      {/* Research Brief Form */}
      <section className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="research-question"
              className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
            >
              Research Question
            </label>
            <textarea
              id="research-question"
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Formulate a focused scientific, academic, or technical research question..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3.5 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span>Try:</span>
              {SAMPLE_QUESTIONS.map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setQuestion(q)}
                  className="text-blue-600 dark:text-blue-400 hover:underline truncate max-w-xs"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="research-scope"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400"
              >
                Scope & Constraints (optional)
              </label>
              <input
                id="research-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                placeholder="e.g. 2024–2026 peer-reviewed studies & benchmarks"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="research-urls"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400"
              >
                Reference URLs to Inspect (optional)
              </label>
              <input
                id="research-urls"
                value={urlsText}
                onChange={(e) => setUrlsText(e.target.value)}
                placeholder="https://openalex.org, https://modelcontextprotocol.io"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="research-citation"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400"
              >
                Citation Format
              </label>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/70">
                {(['APA 7', 'IEEE', 'Markdown'] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setCitationStyle(style)}
                    className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      citationStyle === style
                        ? 'bg-white dark:bg-[#11131A] text-zinc-900 dark:text-zinc-100 shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="text-sm text-red-600 dark:text-red-400">{errorMsg}</div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={running || !question.trim()}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {running ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Searching & synthesizing...</span>
                </>
              ) : (
                <>
                  <FlaskConical className="w-4 h-4" />
                  <span>Run Grounded Research</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Report Viewer + Library */}
      {activeReport ? (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-8 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
              <div className="space-y-1 min-w-0">
                <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                  {activeReport.question}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span>{activeReport.citationStyle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    {activeReport.verificationStatus}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {activeReport.citations.length} live sources
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openShareReport(activeReport)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>Share</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportMarkdown(activeReport)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Markdown</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-6">
              <MarkdownView content={activeReport.markdownBody} />
            </div>
          </div>

          <div className="lg:col-span-4 space-y-6">
            {/* Live Grounded Citations */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Retrieved Web Sources ({activeReport.citations.length})
              </h3>
              {activeReport.citations.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  No external web chunks were returned for this query.
                </p>
              ) : (
                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800 border-y border-zinc-200 dark:border-zinc-800">
                  {activeReport.citations.map((c) => (
                    <li key={c.uri} className="py-2.5">
                      <a
                        href={c.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group block space-y-0.5"
                      >
                        <div className="flex items-start justify-between gap-2 text-xs font-medium text-blue-600 dark:text-blue-400 group-hover:underline">
                          <span>{c.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 mt-0.5" />
                        </div>
                        {c.domain && (
                          <div className="text-[11px] font-mono text-zinc-400 truncate">
                            {c.domain}
                          </div>
                        )}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Report History */}
            {state.researchReports.length > 1 && (
              <div className="space-y-2.5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Saved Research Library
                </h3>
                <div className="space-y-1.5">
                  {state.researchReports.map((rep) => (
                    <button
                      key={rep.id}
                      onClick={() => setActiveReportId(rep.id)}
                      className={`w-full text-left p-2.5 rounded-lg text-xs transition-colors ${
                        rep.id === activeReport.id
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-medium'
                          : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100/60 dark:hover:bg-zinc-800/40'
                      }`}
                    >
                      <div className="truncate">{rep.question}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        {rep.citationStyle} · {rep.citations.length} sources
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 p-8 text-center space-y-2">
          <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            No research reports generated yet
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
            Submit a research question above to run live web-grounded evidence collection, comparative analysis, and verified bibliography export.
          </p>
        </section>
      )}

      <ShareArtifactModal
        open={Boolean(shareTarget)}
        source={shareTarget}
        state={state}
        onStateChange={onStateChange}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
