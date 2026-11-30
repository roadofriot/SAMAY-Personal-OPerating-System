import { useMemo, useState } from 'react';
import { Download, Pin, Plus, Search, Trash2 } from 'lucide-react';
import type { MemoryLayer, SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';

interface MemoryGraphViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const LAYERS: Array<{ id: 'all' | MemoryLayer; label: string }> = [
  { id: 'all', label: 'All Layers' },
  { id: 'working', label: 'Working' },
  { id: 'episodic', label: 'Episodic' },
  { id: 'semantic', label: 'Semantic' },
  { id: 'procedural', label: 'Procedural' },
  { id: 'project', label: 'Project' },
];

const NODE_COLORS: Record<string, string> = {
  user: '#2563EB',
  project: '#0F766E',
  decision: '#B45309',
  technology: '#4F46E5',
  agent: '#0369A1',
  tool: '#52525B',
};

export function MemoryGraphView({ state, onStateChange }: MemoryGraphViewProps) {
  const [layerFilter, setLayerFilter] = useState<'all' | MemoryLayer>('all');
  const [query, setQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string>(
    state.graph.nodes[0]?.id ?? ''
  );
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [layer, setLayer] = useState<MemoryLayer>('semantic');
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.memories.filter((m) => {
      if (layerFilter !== 'all' && m.layer !== layerFilter) return false;
      if (!q) return true;
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.source.toLowerCase().includes(q)
      );
    });
  }, [state.memories, layerFilter, query]);

  const selectedNode = state.graph.nodes.find((n) => n.id === selectedNodeId);
  const connectedEdges = state.graph.edges.filter(
    (e) => e.source === selectedNodeId || e.target === selectedNodeId
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    try {
      const { state: next } = await samayApi.createMemory({
        title: title.trim(),
        content: content.trim(),
        layer,
        source: 'Manual Operator Entry',
        pinned: true,
      });
      onStateChange(next);
      setTitle('');
      setContent('');
      setAdding(false);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (id: string, pinned: boolean) => {
    const { state: next } = await samayApi.updateMemory(id, { pinned: !pinned });
    onStateChange(next);
  };

  const handleDelete = async (id: string) => {
    const { state: next } = await samayApi.deleteMemory(id);
    onStateChange(next);
  };

  const exportMemories = () => {
    const blob = new Blob([JSON.stringify(state.memories, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'samay-memory-export.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-6xl mx-auto px-6 py-8 space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
            Memory & Knowledge Graph
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-2xl">
            Five structured memory layers retrieved selectively within your context token budget. Pinned records remain prioritized across conversations.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={exportMemories}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            onClick={() => setAdding((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{adding ? 'Cancel' : 'Add Memory'}</span>
          </button>
        </div>
      </div>

      {/* Add Memory Form */}
      {adding && (
        <form
          onSubmit={handleAdd}
          className="rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-5 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2 space-y-1">
              <label htmlFor="mem-title" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Title
              </label>
              <input
                id="mem-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Preferred Python async stack"
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="mem-layer" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Memory Layer
              </label>
              <select
                id="mem-layer"
                value={layer}
                onChange={(e) => setLayer(e.target.value as MemoryLayer)}
                className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none"
              >
                <option value="semantic">Semantic (Facts & Preferences)</option>
                <option value="project">Project (Goals & Architecture)</option>
                <option value="procedural">Procedural (Workflows & Rules)</option>
                <option value="episodic">Episodic (Decisions & Events)</option>
                <option value="working">Working (Current Session)</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="mem-content" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
              Memory Content
            </label>
            <textarea
              id="mem-content"
              rows={2}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write the concise preference, decision, or constraint SAMAY should remember..."
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-[#FAFAFA] dark:bg-[#0D0F15] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !title.trim() || !content.trim()}
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save to Memory'}
            </button>
          </div>
        </form>
      )}

      {/* Interactive Knowledge Graph */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-4">
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Contextual Knowledge Graph
            </span>
            <span className="text-xs text-zinc-400 font-mono tabular-nums">
              {state.graph.nodes.length} entities · {state.graph.edges.length} relations
            </span>
          </div>
          <svg
            viewBox="0 0 680 370"
            className="w-full h-72 select-none"
            role="img"
            aria-label="SAMAY Knowledge Graph"
          >
            {state.graph.edges.map((edge) => {
              const src = state.graph.nodes.find((n) => n.id === edge.source);
              const dst = state.graph.nodes.find((n) => n.id === edge.target);
              if (!src || !dst) return null;
              const isHighlighted =
                edge.source === selectedNodeId || edge.target === selectedNodeId;
              const midX = (src.x + dst.x) / 2;
              const midY = (src.y + dst.y) / 2;
              return (
                <g key={edge.id}>
                  <line
                    x1={src.x}
                    y1={src.y}
                    x2={dst.x}
                    y2={dst.y}
                    stroke={isHighlighted ? '#2563EB' : '#A1A1AA'}
                    strokeOpacity={isHighlighted ? 0.85 : 0.35}
                    strokeWidth={isHighlighted ? 1.8 : 1}
                  />
                  <text
                    x={midX}
                    y={midY - 4}
                    textAnchor="middle"
                    className="fill-zinc-400 dark:fill-zinc-500 text-[10px]"
                  >
                    {edge.relation}
                  </text>
                </g>
              );
            })}

            {state.graph.nodes.map((node) => {
              const active = node.id === selectedNodeId;
              const accent = NODE_COLORS[node.kind] || '#2563EB';
              return (
                <g
                  key={node.id}
                  onClick={() => setSelectedNodeId(node.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={active ? 22 : 18}
                    fill={active ? accent : 'currentColor'}
                    className={
                      active
                        ? ''
                        : 'text-zinc-100 dark:text-zinc-800 stroke-zinc-300 dark:stroke-zinc-700'
                    }
                    stroke={active ? accent : undefined}
                    strokeWidth={active ? 2 : 1.25}
                  />
                  <text
                    x={node.x}
                    y={node.y + 34}
                    textAnchor="middle"
                    className={`text-[11px] font-medium ${
                      active
                        ? 'fill-zinc-950 dark:fill-zinc-50'
                        : 'fill-zinc-600 dark:fill-zinc-400'
                    }`}
                  >
                    {node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="lg:col-span-4 rounded-xl bg-white dark:bg-[#11131A] border border-zinc-200 dark:border-zinc-800 p-5 flex flex-col justify-between space-y-4">
          {selectedNode ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="text-xs text-zinc-500 dark:text-zinc-400 capitalize">
                  Entity · {selectedNode.kind}
                </div>
                <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedNode.label}
                </h3>
              </div>

              <div className="space-y-2 pt-3 border-t border-zinc-200 dark:border-zinc-800">
                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Connected Relationships ({connectedEdges.length})
                </div>
                <ul className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300">
                  {connectedEdges.map((edge) => {
                    const otherId =
                      edge.source === selectedNode.id ? edge.target : edge.source;
                    const other = state.graph.nodes.find((n) => n.id === otherId);
                    const direction =
                      edge.source === selectedNode.id
                        ? `${edge.relation} → ${other?.label}`
                        : `${other?.label} → ${edge.relation}`;
                    return <li key={edge.id}>{direction}</li>;
                  })}
                </ul>
              </div>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Select an entity node to inspect links.</p>
          )}
          <p className="text-xs text-zinc-400 dark:text-zinc-500">
            Click any node to inspect how projects, decisions, agents, and tools connect in SAMAY’s retrieval graph.
          </p>
        </div>
      </section>

      {/* Filter Bar & Memory Table */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800/70">
            {LAYERS.map((l) => (
              <button
                key={l.id}
                onClick={() => setLayerFilter(l.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  layerFilter === l.id
                    ? 'bg-white dark:bg-[#11131A] text-zinc-950 dark:text-zinc-50 shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search memory records..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#11131A] text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-sm text-zinc-500">
            No memory records match your filter.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-y border-zinc-200 dark:border-zinc-800">
            {filtered.map((mem) => (
              <div
                key={mem.id}
                className="py-4 flex items-start justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    <span>{mem.title}</span>
                    {mem.pinned && (
                      <span className="text-xs font-normal text-blue-600 dark:text-blue-400">
                        · Pinned
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-3xl">
                    {mem.content}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 dark:text-zinc-500 font-mono tabular-nums">
                    <span className="capitalize font-sans">{mem.layer} memory</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{mem.source}</span>
                    <span aria-hidden="true">·</span>
                    <span>{Math.round(mem.confidence * 100)}% confidence</span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => void handleTogglePin(mem.id, mem.pinned)}
                    aria-label={mem.pinned ? 'Unpin memory' : 'Pin memory'}
                    className={`p-2 rounded-lg transition-colors ${
                      mem.pinned
                        ? 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40'
                        : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Pin className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => void handleDelete(mem.id)}
                    aria-label="Delete memory"
                    className="p-2 rounded-lg text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
