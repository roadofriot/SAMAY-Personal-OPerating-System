import { useState } from 'react';
import { Plus, ShieldAlert } from 'lucide-react';
import type { SamayState, SkillItem } from '../../shared/types';
import { samayApi } from '../lib/api';

interface SkillsMcpViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

export function SkillsMcpView({ state, onStateChange }: SkillsMcpViewProps) {
  const [tab, setTab] = useState<'skills' | 'mcp'>('skills');
  const [selectedSkillId, setSelectedSkillId] = useState<string>(
    state.skills[0]?.id ?? ''
  );

  // New Skill form state
  const [addingSkill, setAddingSkill] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillCategory, setSkillCategory] =
    useState<SkillItem['category']>('engineering');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillInstructions, setSkillInstructions] = useState('');

  // New MCP Server form state
  const [addingMcp, setAddingMcp] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpEndpoint, setMcpEndpoint] = useState('');
  const [mcpTransport, setMcpTransport] = useState<
    'stdio' | 'sse' | 'streamable-http'
  >('streamable-http');
  const [mcpDesc, setMcpDesc] = useState('');

  const selectedSkill =
    state.skills.find((s) => s.id === selectedSkillId) ?? state.skills[0];

  const handleToggleSkill = async (id: string, enabled: boolean) => {
    const { state: next } = await samayApi.toggleSkill(id, !enabled);
    onStateChange(next);
  };

  const handleCreateSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!skillName.trim() || !skillInstructions.trim()) return;
    const { state: next } = await samayApi.createSkill({
      name: skillName.trim(),
      category: skillCategory,
      description: skillDesc.trim(),
      instructions: skillInstructions.trim(),
    });
    onStateChange(next);
    setSkillName('');
    setSkillDesc('');
    setSkillInstructions('');
    setAddingSkill(false);
  };

  const handleRegisterMcp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mcpName.trim() || !mcpEndpoint.trim()) return;
    const { state: next } = await samayApi.registerMcp({
      name: mcpName.trim(),
      endpoint: mcpEndpoint.trim(),
      transport: mcpTransport,
      scope: mcpTransport === 'stdio' ? 'local' : 'remote',
      description: mcpDesc.trim(),
    });
    onStateChange(next);
    setMcpName('');
    setMcpEndpoint('');
    setMcpDesc('');
    setAddingMcp(false);
  };

  const handleToggleMcpStatus = async (
    id: string,
    currentStatus: string
  ) => {
    const nextStatus = currentStatus === 'connected' ? 'disabled' : 'connected';
    const { state: next } = await samayApi.updateMcp(id, { status: nextStatus });
    onStateChange(next);
  };

  const handleToggleMcpTool = async (
    serverId: string,
    toolName: string,
    allowed: boolean
  ) => {
    const { state: next } = await samayApi.updateMcp(serverId, {
      toolName,
      allowed: !allowed,
    });
    onStateChange(next);
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Skills & MCP Tool Hub
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-2xl">
            Enabled portable Agent Skills directly shape SAMAY’s reasoning and code standards. External MCP servers are permission-scoped and treated as untrusted data sources.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/70 shrink-0">
          <button
            onClick={() => setTab('skills')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'skills'
                ? 'bg-white dark:bg-[#11131A] text-zinc-950 dark:text-zinc-50 shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            Agent Skills ({state.skills.length})
          </button>
          <button
            onClick={() => setTab('mcp')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'mcp'
                ? 'bg-white dark:bg-[#11131A] text-zinc-950 dark:text-zinc-50 shadow-sm'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            MCP Hub ({state.mcpServers.length})
          </button>
        </div>
      </div>

      {tab === 'skills' ? (
        <div className="space-y-6">
          <div className="flex justify-end">
            <button
              onClick={() => setAddingSkill((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingSkill ? 'Cancel' : 'Create Skill'}</span>
            </button>
          </div>

          {addingSkill && (
            <form
              onSubmit={handleCreateSkill}
              className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  value={skillName}
                  onChange={(e) => setSkillName(e.target.value)}
                  placeholder="Skill name (e.g. TypeScript Strict Review)"
                  className="md:col-span-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
                <select
                  value={skillCategory}
                  onChange={(e) =>
                    setSkillCategory(e.target.value as SkillItem['category'])
                  }
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                >
                  <option value="engineering">Engineering</option>
                  <option value="research">Research</option>
                  <option value="productivity">Productivity</option>
                  <option value="security">Security</option>
                  <option value="system">System</option>
                </select>
              </div>
              <input
                value={skillDesc}
                onChange={(e) => setSkillDesc(e.target.value)}
                placeholder="One-sentence description of what this skill enforces"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
              <textarea
                rows={3}
                value={skillInstructions}
                onChange={(e) => setSkillInstructions(e.target.value)}
                placeholder="SKILL.md procedural instructions injected into SAMAY when active..."
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700"
                >
                  Save Portable Skill
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Skill Registry List */}
            <div className="lg:col-span-5 divide-y divide-zinc-200 dark:divide-zinc-800 border-y border-zinc-200 dark:border-zinc-800">
              {state.skills.map((skill) => {
                const isSelected = skill.id === selectedSkill?.id;
                return (
                  <div
                    key={skill.id}
                    className={`py-3.5 px-2 flex items-start justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-zinc-100/70 dark:bg-zinc-800/40' : ''
                    }`}
                  >
                    <button
                      onClick={() => setSelectedSkillId(skill.id)}
                      className="text-left min-w-0 flex-1 space-y-0.5"
                    >
                      <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {skill.name}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400">
                        {skill.category} · v{skill.version} · {skill.license}
                      </div>
                    </button>
                    <button
                      onClick={() => void handleToggleSkill(skill.id, skill.enabled)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        skill.enabled
                          ? 'bg-blue-600 text-white hover:bg-blue-700'
                          : 'border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {skill.enabled ? 'Active' : 'Enable'}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* SKILL.md Inspector */}
            <div className="lg:col-span-7">
              {selectedSkill && (
                <div className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-6 space-y-5">
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="space-y-1">
                      <div className="font-mono text-xs text-zinc-400">
                        skills/{selectedSkill.slug}/SKILL.md
                      </div>
                      <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                        {selectedSkill.name}
                      </h2>
                      <p className="text-sm text-zinc-600 dark:text-zinc-400">
                        {selectedSkill.description}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 text-sm">
                    <div className="space-y-1">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Activation Criteria
                      </div>
                      <p className="text-zinc-800 dark:text-zinc-200">
                        {selectedSkill.activationCriteria}
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Procedural Instructions
                      </div>
                      <pre className="p-4 rounded-lg bg-[#FAFAFA] dark:bg-[#0D0F15] border border-zinc-200 dark:border-zinc-800 text-xs font-mono whitespace-pre-wrap text-zinc-800 dark:text-zinc-200 leading-relaxed">
                        {selectedSkill.instructions}
                      </pre>
                    </div>

                    <div className="space-y-1">
                      <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        Safety Constraints
                      </div>
                      <p className="text-zinc-700 dark:text-zinc-300 text-xs">
                        {selectedSkill.safetyConstraints}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-400">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                Zero-trust MCP policy: All tool responses are treated as untrusted data; high-risk tools remain locked unless explicitly allowed.
              </span>
            </div>
            <button
              onClick={() => setAddingMcp((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{addingMcp ? 'Cancel' : 'Add MCP Server'}</span>
            </button>
          </div>

          {addingMcp && (
            <form
              onSubmit={handleRegisterMcp}
              className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  value={mcpName}
                  onChange={(e) => setMcpName(e.target.value)}
                  placeholder="Server name (e.g. Postgres Read-Only MCP)"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                />
                <input
                  value={mcpEndpoint}
                  onChange={(e) => setMcpEndpoint(e.target.value)}
                  placeholder="Endpoint or stdio command"
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm font-mono text-zinc-900 dark:text-zinc-100"
                />
                <select
                  value={mcpTransport}
                  onChange={(e) =>
                    setMcpTransport(
                      e.target.value as 'stdio' | 'sse' | 'streamable-http'
                    )
                  }
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
                >
                  <option value="streamable-http">Streamable HTTP (Remote)</option>
                  <option value="stdio">stdio (Local Process)</option>
                  <option value="sse">SSE (Remote)</option>
                </select>
              </div>
              <input
                value={mcpDesc}
                onChange={(e) => setMcpDesc(e.target.value)}
                placeholder="Purpose and trust boundary notes"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700"
                >
                  Register MCP Server
                </button>
              </div>
            </form>
          )}

          <div className="space-y-4">
            {state.mcpServers.map((srv) => (
              <div
                key={srv.id}
                className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                        {srv.name}
                      </h3>
                      <span
                        className={`text-xs font-medium ${
                          srv.status === 'connected'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : srv.status === 'requires_approval'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-zinc-400'
                        }`}
                      >
                        · {srv.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="font-mono text-xs text-zinc-500 dark:text-zinc-400 break-all">
                      {srv.endpoint} · {srv.transport} · {srv.scope}
                    </div>
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      {srv.description}
                    </p>
                  </div>

                  <button
                    onClick={() => void handleToggleMcpStatus(srv.id, srv.status)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {srv.status === 'connected' ? 'Disconnect' : 'Enable Server'}
                  </button>
                </div>

                {/* Per-tool permission allowlist */}
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="text-zinc-500 dark:text-zinc-400">
                        <th className="py-1.5 pr-4 font-medium">Tool</th>
                        <th className="py-1.5 pr-4 font-medium">Description</th>
                        <th className="py-1.5 pr-4 font-medium">Risk Tier</th>
                        <th className="py-1.5 text-right font-medium">Allowlist</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                      {srv.tools.map((tool) => (
                        <tr key={tool.name}>
                          <td className="py-2 pr-4 font-mono text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                            {tool.name}
                          </td>
                          <td className="py-2 pr-4 text-zinc-500 dark:text-zinc-400">
                            {tool.description}
                          </td>
                          <td className="py-2 pr-4 capitalize whitespace-nowrap">
                            <span
                              className={
                                tool.risk === 'high'
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : tool.risk === 'medium'
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : 'text-zinc-600 dark:text-zinc-400'
                              }
                            >
                              {tool.risk}
                            </span>
                          </td>
                          <td className="py-2 text-right whitespace-nowrap">
                            <button
                              onClick={() =>
                                void handleToggleMcpTool(srv.id, tool.name, tool.allowed)
                              }
                              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                                tool.allowed
                                  ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                                  : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                              }`}
                            >
                              {tool.allowed ? 'Allowed' : 'Blocked'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
