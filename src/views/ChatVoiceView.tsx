import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  AudioLines,
  ExternalLink,
  Globe,
  Loader2,
  Mic,
  Paperclip,
  Plus,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AttachmentPayload,
  MoodMode,
  SamayState,
  ToneAdaptationSnapshot,
} from '../../shared/types';
import { samayApi } from '../lib/api';
import { MarkdownView } from '../components/MarkdownView';
import { TonePersonalityManager } from '../components/TonePersonalityManager';

interface ChatVoiceViewProps {
  state: SamayState;
  activeConversationId: string;
  initialDraftPrompt?: string;
  startVoiceImmediately?: boolean;
  onConsumeInitialDraft: () => void;
  onSelectConversation: (id: string) => void;
  onStateChange: (next: SamayState) => void;
  onMemoriesRetrieved: (memories: string[]) => void;
  onOpenLiveVoice?: () => void;
}

const MOODS: Array<{ id: MoodMode; label: string }> = [
  { id: 'adaptive', label: 'Adaptive' },
  { id: 'focused', label: 'Focused' },
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'direct', label: 'Direct' },
  { id: 'learning', label: 'Learning' },
  { id: 'brainstorming', label: 'Brainstorming' },
  { id: 'professional', label: 'Professional' },
  { id: 'calm', label: 'Calm' },
];

export function ChatVoiceView({
  state,
  activeConversationId,
  initialDraftPrompt,
  startVoiceImmediately,
  onConsumeInitialDraft,
  onSelectConversation,
  onStateChange,
  onMemoriesRetrieved,
  onOpenLiveVoice,
}: ChatVoiceViewProps) {
  const [input, setInput] = useState('');
  const [mood, setMood] = useState<MoodMode>(state.settings.defaultMood);
  const [forceSearch, setForceSearch] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentPayload[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [pendingUserText, setPendingUserText] = useState('');
  const [liveTone, setLiveTone] = useState<ToneAdaptationSnapshot | null>(
    state.toneProfile?.currentSnapshot ?? null
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice STT & TTS states
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [loadingVoiceId, setLoadingVoiceId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const activeConv =
    state.conversations.find((c) => c.id === activeConversationId) ??
    state.conversations[0];

  useEffect(() => {
    setMood(state.settings.defaultMood);
  }, [state.settings.defaultMood]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConv?.messages.length, streamingText]);

  useEffect(() => {
    if (initialDraftPrompt) {
      const promptToSend = initialDraftPrompt;
      onConsumeInitialDraft();
      void sendMessage(promptToSend);
    } else if (startVoiceImmediately) {
      onConsumeInitialDraft();
      void startRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraftPrompt, startVoiceImmediately]);

  useEffect(() => {
    return () => {
      activeAudioRef.current?.pause();
    };
  }, []);

  const stopSpeaking = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    setSpeakingMsgId(null);
  };

  const speakMessage = async (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    setLoadingVoiceId(msgId);
    setErrorMsg(null);
    try {
      const { audioBase64, mimeType } = await samayApi.synthesizeSpeech(
        text,
        state.settings.voiceName,
        mood
      );
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      activeAudioRef.current = audio;
      setSpeakingMsgId(msgId);
      audio.onended = () => {
        setSpeakingMsgId(null);
        activeAudioRef.current = null;
      };
      audio.onerror = () => {
        setSpeakingMsgId(null);
        activeAudioRef.current = null;
      };
      await audio.play();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to synthesize speech.');
    } finally {
      setLoadingVoiceId(null);
    }
  };

  const startRecording = async () => {
    // Interrupt any currently playing TTS when the user speaks
    stopSpeaking();
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size < 100) return;

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = String(reader.result || '');
              resolve(res.split(',')[1] || '');
            };
            reader.onerror = () => reject(new Error('Failed reading recorded audio'));
            reader.readAsDataURL(blob);
          });

          const { transcript } = await samayApi.transcribeAudio(
            base64,
            'audio/webm',
            state.settings.voiceLanguage
          );
          if (transcript) {
            setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
          }
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setErrorMsg('Microphone permission was denied or no audio input device is available.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 3);
    const loaded: AttachmentPayload[] = [];

    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) {
        setErrorMsg(`${file.name} exceeds the 8 MB upload limit.`);
        continue;
      }
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });
      loaded.push({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64,
        sizeBytes: file.size,
      });
    }

    setAttachments((prev) => [...prev, ...loaded]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || isStreaming) return;

    setErrorMsg(null);
    setInput('');
    setPendingUserText(text);
    setStreamingText('');
    setIsStreaming(true);

    const payloadAttachments = [...attachments];
    setAttachments([]);

    try {
      const convId = activeConv?.id || `conv-${Date.now()}`;
      const result = await samayApi.streamChat({
        conversationId: convId,
        message: text,
        mood,
        attachments: payloadAttachments,
        forceSearch,
        onTone: (snapshot) => {
          setLiveTone(snapshot);
          if (snapshot.mappedMood) setMood(snapshot.mappedMood);
        },
        onChunk: (chunk) => {
          setStreamingText((prev) => prev + chunk);
        },
      });

      if (result.toneSnapshot) {
        setLiveTone(result.toneSnapshot);
      }
      onStateChange(result.state);
      onSelectConversation(result.conversationId);
      onMemoriesRetrieved(result.retrievedMemories);

      if (state.settings.autoSpeakReplies && result.assistantMessage.content) {
        void speakMessage(result.assistantMessage.id, result.assistantMessage.content);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to receive response from SAMAY.');
    } finally {
      setIsStreaming(false);
      setStreamingText('');
      setPendingUserText('');
    }
  };

  const handleNewConversation = async () => {
    try {
      const { conversation, state: next } = await samayApi.createConversation('New Conversation');
      onStateChange(next);
      onSelectConversation(conversation.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create conversation.');
    }
  };

  const handleDeleteConversation = async (id: string) => {
    try {
      const { state: next } = await samayApi.deleteConversation(id);
      onStateChange(next);
      if (id === activeConversationId && next.conversations[0]) {
        onSelectConversation(next.conversations[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not delete conversation.');
    }
  };

  return (
    <div className="flex h-full min-h-0 gap-3">
      {/* Secondary Conversation List */}
      <div className="hidden lg:flex w-64 shrink-0 flex-col samay-glass rounded-3xl overflow-hidden">
        <div className="p-3.5 border-b border-slate-200/70 dark:border-emerald-400/15">
          <button
            onClick={handleNewConversation}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-opacity whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New conversation</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
          {state.conversations.map((conv) => {
            const active = conv.id === activeConv?.id;
            return (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-1 rounded-xl px-3 py-2 text-xs transition-colors ${
                  active
                    ? 'bg-[#0E3A5D]/10 dark:bg-emerald-500/20 text-[#0E3A5D] dark:text-emerald-100 font-semibold'
                    : 'text-slate-600 dark:text-emerald-100/70 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10'
                }`}
              >
                <button
                  onClick={() => onSelectConversation(conv.id)}
                  className="flex-1 text-left truncate cursor-pointer"
                >
                  {conv.title}
                </button>
                {state.conversations.length > 1 && (
                  <button
                    onClick={() => handleDeleteConversation(conv.id)}
                    aria-label={`Delete ${conv.title}`}
                    className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 transition-opacity"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Conversational Surface */}
      <div className="flex-1 flex flex-col min-w-0 h-full samay-glass rounded-3xl overflow-hidden">
        {/* Minimal Conversation Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-slate-200/70 dark:border-emerald-400/15">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-emerald-200/70 min-w-0">
            <span className="font-semibold text-slate-900 dark:text-emerald-50 truncate">
              {activeConv?.title || 'Conversation'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">Voice: {state.settings.voiceName}</span>
          </div>

          <div className="flex items-center gap-2">
            {onOpenLiveVoice && (
              <button
                type="button"
                onClick={onOpenLiveVoice}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              >
                <AudioLines className="w-3.5 h-3.5" />
                <span>Live Voice</span>
              </button>
            )}

            <TonePersonalityManager
              state={state}
              liveSnapshot={liveTone}
              onStateChange={onStateChange}
              compact
            />

            <select
              id="samay-mood-select"
              aria-label="Mood override"
              value={mood}
              onChange={(e) => setMood(e.target.value as MoodMode)}
              className="hidden sm:block rounded-xl border border-slate-200/80 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811]/80 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-emerald-100 focus:outline-none"
            >
              {MOODS.map((m) => (
                <option key={m.id} value={m.id} className="bg-white dark:bg-[#051811]">
                  {m.label}
                </option>
              ))}
            </select>

            {speakingMsgId && (
              <button
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-300 bg-rose-500/12 hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0"
              >
                <VolumeX className="w-3.5 h-3.5" />
                <span>Interrupt voice</span>
              </button>
            )}
          </div>
        </div>

        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto px-6 py-8">
          <div className="max-w-3xl mx-auto space-y-8">
            {(!activeConv || activeConv.messages.length === 0) && !pendingUserText && (
              <div className="py-12 space-y-2">
                <h2 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                  Start a conversation
                </h2>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-lg leading-relaxed">
                  SAMAY automatically selects the right model tier, injects relevant project memory, and grounds current questions with live search. Click the microphone to speak naturally.
                </p>
              </div>
            )}

            {activeConv?.messages.map((msg) => (
              <article
                key={msg.id}
                className={`space-y-2 ${
                  msg.role === 'user' ? 'pl-8 md:pl-16' : ''
                }`}
              >
                <div
                  className={
                    msg.role === 'user'
                      ? 'ml-auto w-fit max-w-full rounded-xl bg-zinc-100 dark:bg-zinc-800/80 px-4 py-3 text-[15px] text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-900 dark:text-zinc-100'
                  }
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-2 mb-2.5">
                      {msg.attachments.map((att, idx) => (
                        <div
                          key={`${att.name}-${idx}`}
                          className="text-xs text-zinc-600 dark:text-zinc-300"
                        >
                          {att.previewDataUrl ? (
                            <img
                              src={att.previewDataUrl}
                              alt={att.name}
                              referrerPolicy="no-referrer"
                              className="max-h-44 rounded-lg border border-zinc-200 dark:border-zinc-700 object-cover"
                            />
                          ) : (
                            <span>Attached: {att.name}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : (
                    <MarkdownView content={msg.content} />
                  )}
                </div>

                {/* Assistant Grounding Citations & Clean Unboxed Routing Metadata */}
                {msg.role === 'assistant' && (
                  <div className="space-y-2 pt-1">
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-medium text-zinc-700 dark:text-zinc-300">
                          Sources:
                        </span>
                        {msg.citations.slice(0, 6).map((c) => (
                          <a
                            key={c.uri}
                            href={c.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[220px] truncate"
                          >
                            <span className="truncate">{c.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400 dark:text-zinc-500">
                      <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
                        {msg.routing && (
                          <>
                            <span>{msg.routing.model}</span>
                            <span aria-hidden="true">·</span>
                            <span>{msg.routing.category.replace('_', ' ')}</span>
                            <span aria-hidden="true">·</span>
                            <span>thinking {msg.routing.thinkingLevel.toLowerCase()}</span>
                            {msg.routing.latencyMs !== undefined && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{(msg.routing.latencyMs / 1000).toFixed(2)}s</span>
                              </>
                            )}
                          </>
                        )}
                        {msg.toneAdaptation && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans text-slate-500 dark:text-emerald-300/80 capitalize">
                              {msg.toneAdaptation.recommendedStyle} ({msg.toneAdaptation.emotionalState})
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        onClick={() => speakMessage(msg.id, msg.content)}
                        disabled={loadingVoiceId === msg.id}
                        className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
                      >
                        {loadingVoiceId === msg.id ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Synthesizing...</span>
                          </>
                        ) : speakingMsgId === msg.id ? (
                          <>
                            <Square className="w-3 h-3 fill-current" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>Speak</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))}

            {/* Optimistic Streaming Turn */}
            {pendingUserText && (
              <div className="space-y-6">
                <div className="pl-8 md:pl-16">
                  <div className="ml-auto w-fit max-w-full rounded-xl bg-zinc-100 dark:bg-zinc-800/80 px-4 py-3 text-[15px] text-zinc-900 dark:text-zinc-100">
                    <p className="whitespace-pre-wrap leading-relaxed">{pendingUserText}</p>
                  </div>
                </div>
                <div className="text-zinc-900 dark:text-zinc-100">
                  {streamingText ? (
                    <MarkdownView content={streamingText} />
                  ) : (
                    <div className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Routing task and assembling context...</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
                <span>{errorMsg}</span>
                <button
                  onClick={() => setErrorMsg(null)}
                  className="text-red-500 hover:text-red-700"
                  aria-label="Dismiss error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="border-t border-slate-200/70 dark:border-emerald-400/15 bg-white/60 dark:bg-[#051811]/60 px-6 py-4">
          <div className="max-w-3xl mx-auto space-y-2">
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={`${att.name}-${idx}`}
                    className="inline-flex items-center gap-2 rounded-xl samay-card px-2.5 py-1 text-xs text-slate-700 dark:text-emerald-100"
                  >
                    <span className="truncate max-w-[180px]">{att.name}</span>
                    <button
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove ${att.name}`}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-emerald-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 bg-white/90 dark:bg-[#061D15]/90 p-2 focus-within:border-sky-400 dark:focus-within:border-emerald-400 transition-colors">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                rows={2}
                placeholder={
                  isRecording
                    ? 'Listening to your voice... click Stop when finished.'
                    : isTranscribing
                    ? 'Transcribing speech via Gemini 3.5 Transcribe...'
                    : 'Message SAMAY...'
                }
                className="w-full resize-none bg-transparent px-2.5 py-1.5 text-[15px] text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
              />
              <div className="flex items-center justify-between gap-2 pt-2 px-1 border-t border-zinc-200/70 dark:border-zinc-800/70">
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,.pdf,.txt,.md,.json,.csv"
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>Attach</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setForceSearch((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      forceSearch
                        ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                        : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Web Search</span>
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={isRecording ? stopRecording : startRecording}
                    disabled={isTranscribing}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isRecording
                        ? 'bg-red-600 text-white hover:bg-red-700'
                        : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {isTranscribing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Transcribing</span>
                      </>
                    ) : isRecording ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        <span>Stop recording</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" />
                        <span>Speak</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void sendMessage()}
                    disabled={!input.trim() || isStreaming}
                    aria-label="Send message"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
                  >
                    {isStreaming ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowUp className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
