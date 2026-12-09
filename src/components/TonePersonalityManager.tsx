import { useState } from 'react';
import { ChevronDown, ChevronUp, HeartHandshake, Sliders, Sparkles, X } from 'lucide-react';
import type {
  PersonalityStyle,
  SamayState,
  ToneAdaptationSnapshot,
} from '../../shared/types';
import { samayApi } from '../lib/api';

interface TonePersonalityManagerProps {
  state: SamayState;
  liveSnapshot?: ToneAdaptationSnapshot | null;
  onStateChange: (next: SamayState) => void;
  onStyleChanged?: (style: PersonalityStyle | 'auto', directive: string) => void;
  compact?: boolean;
}

const STYLES: Array<{
  id: PersonalityStyle;
  label: string;
  hint: string;
  directive: string;
}> = [
  {
    id: 'professional',
    label: 'Professional',
    hint: 'Executive, structured, decisive',
    directive: 'Shift to a polished, executive, clearly structured professional tone.',
  },
  {
    id: 'casual',
    label: 'Casual',
    hint: 'Natural, warm, conversational',
    directive: 'Shift to a relaxed, warm, everyday conversational tone.',
  },
  {
    id: 'empathetic',
    label: 'Empathetic',
    hint: 'Supportive, calm, reassuring',
    directive: 'Shift to a deeply empathetic, validating, calm, and supportive tone.',
  },
  {
    id: 'technical',
    label: 'Technical',
    hint: 'Senior-engineer depth & precision',
    directive: 'Shift to a rigorous, precise senior software engineer tone.',
  },
  {
    id: 'concise',
    label: 'Concise',
    hint: 'Ultra-brief, zero filler',
    directive: 'Shift to an ultra-concise, direct, high-signal tone with minimal words.',
  },
  {
    id: 'playful',
    label: 'Playful',
    hint: 'Creative, witty, energetic',
    directive: 'Shift to an upbeat, creative, lightly playful conversational tone.',
  },
];

function formatLabel(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : '';
}

export function TonePersonalityManager({
  state,
  liveSnapshot,
  onStateChange,
  onStyleChanged,
  compact = false,
}: TonePersonalityManagerProps) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const profile = state.toneProfile || {
    autoAdapt: true,
    lockedStyle: null,
    empathyBoost: true,
    currentSnapshot: null,
    history: [],
  };

  const activeSnapshot = liveSnapshot || profile.currentSnapshot;
  const activeStyleLabel = profile.autoAdapt
    ? activeSnapshot
      ? `Auto · ${formatLabel(activeSnapshot.recommendedStyle)}`
      : 'Auto-Adapt'
    : profile.lockedStyle
    ? formatLabel(profile.lockedStyle)
    : 'Manual';

  const handlePatch = async (patch: {
    autoAdapt?: boolean;
    lockedStyle?: PersonalityStyle | null;
    empathyBoost?: boolean;
  }) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const { state: next } = await samayApi.updateToneConfig(patch);
      onStateChange(next);
      if (patch.lockedStyle) {
        const meta = STYLES.find((s) => s.id === patch.lockedStyle);
        if (meta) onStyleChanged?.(meta.id, meta.directive);
      } else if (patch.autoAdapt) {
        onStyleChanged?.(
          'auto',
          'Automatically detect user emotion and situational context and adapt tone naturally.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update tone settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative">
      {/* Compact Trigger Button — clean unboxed typography */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-2 rounded-xl border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811]/80 hover:border-[#0E3A5D]/50 dark:hover:border-emerald-400/50 transition-colors cursor-pointer whitespace-nowrap ${
          compact ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-xs'
        }`}
        title="AI Tone & Personality Manager"
      >
        <Sliders className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400 shrink-0" />
        <span className="font-semibold text-slate-900 dark:text-emerald-50">{activeStyleLabel}</span>
        {activeSnapshot && (
          <span className="hidden sm:inline text-slate-500 dark:text-emerald-200/70">
            · {formatLabel(activeSnapshot.emotionalState)}
          </span>
        )}
        {open ? (
          <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}
      </button>

      {/* Expandable Tone & Personality Popover Panel */}
      {open && (
        <div className="absolute right-0 mt-2 z-40 w-[330px] sm:w-[370px] rounded-2xl border border-slate-200 dark:border-emerald-400/25 bg-white dark:bg-[#071D15] shadow-xl p-4 space-y-4 text-left">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50">
                Tone & Personality Manager
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                Adapts SAMAY’s style to your emotional state and live context.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close Tone Manager"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Live Detected State Readout */}
          <div className="pb-3 border-b border-slate-200/80 dark:border-emerald-400/15 space-y-1">
            {activeSnapshot ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700 dark:text-emerald-100">
                  <span className="font-semibold text-[#0E3A5D] dark:text-emerald-300">
                    {formatLabel(activeSnapshot.recommendedStyle)}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span>Feeling: {formatLabel(activeSnapshot.emotionalState)}</span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-emerald-200/70">
                    {activeSnapshot.confidence}%
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-emerald-200/75">
                  Context: {activeSnapshot.detectedContext}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-emerald-100/80 leading-relaxed">
                  {activeSnapshot.rationale}
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                Send a message or speak aloud—SAMAY will detect your emotional cues and adapt automatically.
              </p>
            )}
          </div>

          {/* Auto-Adapt & Empathy Toggles */}
          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-emerald-100">
                <Sparkles className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Auto-adapt during live interactions</span>
              </span>
              <input
                type="checkbox"
                disabled={saving}
                checked={profile.autoAdapt}
                onChange={(e) =>
                  void handlePatch({
                    autoAdapt: e.target.checked,
                    lockedStyle: e.target.checked ? null : profile.lockedStyle || 'professional',
                  })
                }
                className="h-4 w-4 accent-[#0E3A5D] dark:accent-emerald-500 cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-emerald-100">
                <HeartHandshake className="w-3.5 h-3.5 text-[#0E3A5D] dark:text-emerald-400" />
                <span>Empathy boost on stress or fatigue</span>
              </span>
              <input
                type="checkbox"
                disabled={saving}
                checked={profile.empathyBoost}
                onChange={(e) => void handlePatch({ empathyBoost: e.target.checked })}
                className="h-4 w-4 accent-[#0E3A5D] dark:accent-emerald-500 cursor-pointer"
              />
            </label>
          </div>

          {/* Personality Style Grid */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
              <span>Conversational Style Override</span>
              {!profile.autoAdapt && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handlePatch({ autoAdapt: true, lockedStyle: null })}
                  className="text-[#1D63DC] dark:text-emerald-300 hover:underline cursor-pointer"
                >
                  Return to Auto
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {STYLES.map((style) => {
                const isSelected =
                  (!profile.autoAdapt && profile.lockedStyle === style.id) ||
                  (profile.autoAdapt && activeSnapshot?.recommendedStyle === style.id);
                return (
                  <button
                    key={style.id}
                    type="button"
                    disabled={saving}
                    onClick={() => void handlePatch({ autoAdapt: false, lockedStyle: style.id })}
                    className={`text-left px-2.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0E3A5D] text-white border-[#0E3A5D] dark:bg-emerald-500 dark:text-emerald-950 dark:border-emerald-500'
                        : 'border-slate-200/80 dark:border-emerald-400/20 text-slate-800 dark:text-emerald-100 hover:border-[#0E3A5D]/50 dark:hover:border-emerald-400/45'
                    }`}
                  >
                    <div className="text-xs font-semibold leading-tight">{style.label}</div>
                    <div
                      className={`text-[10px] truncate mt-0.5 ${
                        isSelected
                          ? 'text-white/80 dark:text-emerald-950/80'
                          : 'text-slate-500 dark:text-emerald-200/65'
                      }`}
                    >
                      {style.hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-600 dark:text-rose-300">{errorMsg}</p>
          )}

          {/* Recent Adaptation Timeline */}
          {profile.history && profile.history.length > 0 && (
            <div className="pt-3 border-t border-slate-200/80 dark:border-emerald-400/15 space-y-1.5">
              <div className="text-[11px] font-medium text-slate-500 dark:text-emerald-200/70">
                Recent Adaptations
              </div>
              <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
                {profile.history.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-emerald-200/80"
                  >
                    <span className="truncate">
                      <span className="font-semibold text-slate-900 dark:text-emerald-50">
                        {formatLabel(item.recommendedStyle)}
                      </span>
                      {' · '}
                      {formatLabel(item.emotionalState)} ({item.detectedContext})
                    </span>
                    <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                      {new Date(item.updatedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
