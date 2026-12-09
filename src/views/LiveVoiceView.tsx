import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCircle2,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Repeat,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type {
  MoodMode,
  NavSection,
  SamayState,
  ToneAdaptationSnapshot,
  VoiceName,
} from '../../shared/types';
import { SamayOrb } from '../components/SamayOrb';
import { TonePersonalityManager } from '../components/TonePersonalityManager';
import { VoiceCommandsOverlay } from '../components/VoiceCommandsOverlay';
import { samayApi } from '../lib/api';

interface LiveVoiceViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onNavigate: (section: NavSection) => void;
  onTriggerCamera: (autoCapture: boolean) => void;
  onToggleTheme: () => void;
  onToggleStealth: () => void;
  onOpenVoiceGuide?: () => void;
  pendingVoiceCommand?: string;
  onConsumePendingVoiceCommand?: () => void;
}

interface TranscriptTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  intent?: string;
}

type JarvisPersonaId =
  | 'auto'
  | 'kopila'
  | 'open-jarvis'
  | 'vibe-architect'
  | 'calm-companion';

const PERSONAS: Array<{ id: JarvisPersonaId; label: string; description: string }> = [
  { id: 'auto', label: 'Auto-Adapt', description: 'Matches how you talk in real time' },
  { id: 'kopila', label: 'Kopila', description: 'Warm Nepali & English co-pilot' },
  { id: 'open-jarvis', label: 'Open Jarvis', description: 'Sharp executive OS command' },
  { id: 'vibe-architect', label: 'Vibe Architect', description: 'Pair-programming dev partner' },
  { id: 'calm-companion', label: 'Calm Companion', description: 'Unhurried & supportive' },
];

const VOICES: Array<{ id: VoiceName; label: string; character: string }> = [
  { id: 'Zephyr', label: 'Zephyr', character: 'Warm & calm' },
  { id: 'Kore', label: 'Kore', character: 'Crisp & articulate' },
  { id: 'Puck', label: 'Puck', character: 'Bright & upbeat' },
  { id: 'Charon', label: 'Charon', character: 'Deep & grounded' },
  { id: 'Fenrir', label: 'Fenrir', character: 'Focused & direct' },
];

function float32ToBase64Pcm16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodePcm24kToFloat32(base64: string): Float32Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function LiveVoiceView({
  state,
  onStateChange,
  onNavigate,
  onTriggerCamera,
  onToggleTheme,
  onToggleStealth,
  onOpenVoiceGuide,
  pendingVoiceCommand,
  onConsumePendingVoiceCommand,
}: LiveVoiceViewProps) {
  const [engineMode, setEngineMode] = useState<'handsfree-stt' | 'gemini-live'>('gemini-live');
  const [persona, setPersona] = useState<JarvisPersonaId>('auto');
  const [detectedSituation, setDetectedSituation] = useState<string>('Auto-Adapting to your tone');
  const [adaptedTone, setAdaptedTone] = useState<string>('Open Jarvis × Kopila');
  const [liveToneSnapshot, setLiveToneSnapshot] = useState<ToneAdaptationSnapshot | null>(
    state.toneProfile?.currentSnapshot ?? null
  );
  const [continuousMode, setContinuousMode] = useState(true);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening' | 'speaking'>('idle');
  const [transcribing, setTranscribing] = useState(false);
  const [voice, setVoice] = useState<VoiceName>(state.settings.voiceName || 'Zephyr');
  const [mood, setMood] = useState<MoodMode>(state.settings.defaultMood || 'adaptive');
  const [isMuted, setIsMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [turns, setTurns] = useState<TranscriptTurn[]>([]);
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveAiCaption, setLiveAiCaption] = useState('');
  const [textNudge, setTextNudge] = useState('');
  const [showTextBar, setShowTextBar] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Gemini Live WebSocket refs
  const wsRef = useRef<WebSocket | null>(null);
  const liveReadyRef = useRef<boolean>(false);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackAnalyserRef = useRef<AnalyserNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const mutedRef = useRef<boolean>(false);
  const levelRafRef = useRef<number | null>(null);
  const inputLevelRef = useRef<number>(0);
  const outputLevelRef = useRef<number>(0);
  const userDraftRef = useRef<string>('');
  const aiDraftRef = useRef<string>('');

  // MediaRecorder Hands-Free STT refs
  const sttActiveRef = useRef<boolean>(false);
  const sttContinuousRef = useRef<boolean>(true);
  const speakRepliesRef = useRef<boolean>(true);
  const personaRef = useRef<JarvisPersonaId>('auto');
  const moodRef = useRef<MoodMode>(state.settings.defaultMood || 'adaptive');
  const voiceRef = useRef<VoiceName>(state.settings.voiceName || 'Zephyr');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const sttAnalyserRef = useRef<AnalyserNode | null>(null);
  const sttPeakRmsRef = useRef<number>(0);
  const sttSegmentTimerRef = useRef<number | null>(null);
  const sttAudioElRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setMood(state.settings.defaultMood || 'adaptive');
  }, [state.settings.defaultMood]);

  useEffect(() => {
    setVoice(state.settings.voiceName || 'Zephyr');
  }, [state.settings.voiceName]);

  useEffect(() => {
    personaRef.current = persona;
    const found = PERSONAS.find((p) => p.id === persona);
    if (found) {
      setAdaptedTone(found.id === 'auto' ? 'Open Jarvis × Kopila' : found.label);
    }
    // Live mid-call persona steering for Gemini Live
    if (
      engineMode === 'gemini-live' &&
      liveReadyRef.current &&
      wsRef.current?.readyState === WebSocket.OPEN &&
      found
    ) {
      wsRef.current.send(
        JSON.stringify({
          steerTone: `${found.label} (${found.description})`,
        })
      );
    }
  }, [persona, engineMode]);

  useEffect(() => {
    moodRef.current = mood;
    if (
      engineMode === 'gemini-live' &&
      liveReadyRef.current &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ steerTone: `Conversational mood: ${mood}` }));
    }
  }, [mood, engineMode]);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  useEffect(() => {
    sttContinuousRef.current = continuousMode;
  }, [continuousMode]);

  useEffect(() => {
    speakRepliesRef.current = speakReplies;
  }, [speakReplies]);

  const stopPlaybackQueue = () => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (playbackCtxRef.current) {
      nextStartTimeRef.current = playbackCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
    if (sttAudioElRef.current) {
      sttAudioElRef.current.pause();
      sttAudioElRef.current = null;
    }
    outputLevelRef.current = 0;
  };

  const cleanupSession = () => {
    sttActiveRef.current = false;
    if (sttSegmentTimerRef.current) {
      window.clearTimeout(sttSegmentTimerRef.current);
      sttSegmentTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    sttAnalyserRef.current = null;

    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    stopPlaybackQueue();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (playbackCtxRef.current) {
      playbackCtxRef.current.close().catch(() => {});
      playbackCtxRef.current = null;
      playbackAnalyserRef.current = null;
    }

    liveReadyRef.current = false;
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    inputLevelRef.current = 0;
    outputLevelRef.current = 0;
    setAudioLevel(0);
    setTranscribing(false);
    setStatus('idle');
  };

  useEffect(() => {
    return () => {
      cleanupSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard '?' shortcut fallback when rendered without global voice guide handler
  useEffect(() => {
    if (onOpenVoiceGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '?') {
        e.preventDefault();
        setCommandsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onOpenVoiceGuide]);

  const executeVoiceIntent = (intent: string, autoCapturePhoto?: boolean): boolean => {
    if (intent === 'open_camera') {
      cleanupSession();
      onTriggerCamera(Boolean(autoCapturePhoto));
      return true;
    }
    if (intent === 'vibe_code') {
      cleanupSession();
      onNavigate('vibe-code');
      return true;
    }
    if (intent === 'open_files') {
      cleanupSession();
      onNavigate('files');
      return true;
    }
    if (intent === 'open_research') {
      cleanupSession();
      onNavigate('research');
      return true;
    }
    if (intent === 'open_settings') {
      cleanupSession();
      onNavigate('settings');
      return true;
    }
    if (intent === 'open_agents') {
      cleanupSession();
      onNavigate('agents');
      return true;
    }
    if (intent === 'toggle_theme') {
      onToggleTheme();
      return false;
    }
    if (intent === 'toggle_stealth') {
      cleanupSession();
      onToggleStealth();
      return true;
    }
    return false;
  };

  // --- Mode 1: Real-Time MediaRecorder Voice-to-Text Hands-Free Engine ---
  const processRecordedSegment = async (blob: Blob, mimeType: string, hadSpeech: boolean) => {
    if (!hadSpeech || blob.size < 900) {
      return;
    }
    setTranscribing(true);
    setLiveUserCaption('Transcribing voice audio...');
    setErrorMsg(null);
    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await samayApi.handsFreeVoice({
        audioBase64,
        mimeType: mimeType.split(';')[0] || 'audio/webm',
        language: state.settings.voiceLanguage || 'Multilingual',
        speakReply: speakRepliesRef.current,
        persona: personaRef.current,
        mood: moodRef.current,
        voiceName: voiceRef.current,
      });

      onStateChange(res.state);
      if (res.detectedSituation) setDetectedSituation(res.detectedSituation);
      if (res.adaptedTone) setAdaptedTone(res.adaptedTone);

      if (res.transcript) {
        setLiveUserCaption('');
        setLiveAiCaption(res.spokenReply);
        setTurns((prev) => [
          ...prev.slice(-14),
          {
            id: `u-${Date.now()}`,
            role: 'user',
            text: res.transcript,
          },
          {
            id: `a-${Date.now() + 1}`,
            role: 'assistant',
            text: res.spokenReply,
            intent: res.intent,
          },
        ]);

        // Execute recognized hands-free actions seamlessly
        if (executeVoiceIntent(res.intent, res.autoCapturePhoto)) {
          return;
        }

        if (res.audioBase64 && res.audioMimeType && speakRepliesRef.current) {
          setStatus('speaking');
          const audio = new Audio(`data:${res.audioMimeType};base64,${res.audioBase64}`);
          sttAudioElRef.current = audio;
          await new Promise<void>((resolve) => {
            audio.onended = () => resolve();
            audio.onerror = () => resolve();
            audio.play().catch(() => resolve());
          });
          sttAudioElRef.current = null;
          if (sttActiveRef.current) setStatus('listening');
        }
      } else {
        setLiveUserCaption('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Voice transcription failed.');
      setLiveUserCaption('');
    } finally {
      setTranscribing(false);
    }
  };

  const launchMediaRecorderSegment = () => {
    const stream = micStreamRef.current;
    if (!sttActiveRef.current || !stream) return;

    sttPeakRmsRef.current = 0;
    const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/webm')
      ? 'audio/webm'
      : '';

    const recorder = preferredMime
      ? new MediaRecorder(stream, { mimeType: preferredMime })
      : new MediaRecorder(stream);
    mediaRecorderRef.current = recorder;

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onstop = async () => {
      const mimeType = recorder.mimeType || 'audio/webm';
      const blob = new Blob(chunks, { type: mimeType });
      const hadSpeech = !mutedRef.current && sttPeakRmsRef.current > 0.018;

      await processRecordedSegment(blob, mimeType, hadSpeech);

      if (sttActiveRef.current && sttContinuousRef.current) {
        setStatus('listening');
        launchMediaRecorderSegment();
      } else if (sttActiveRef.current) {
        cleanupSession();
      }
    };

    recorder.start();
    if (sttContinuousRef.current) {
      sttSegmentTimerRef.current = window.setTimeout(() => {
        if (recorder.state === 'recording') {
          recorder.stop();
        }
      }, 4800);
    }
  };

  const startHandsFreeSttSession = async () => {
    cleanupSession();
    setErrorMsg(null);
    setStatus('connecting');
    setLiveUserCaption('');
    setLiveAiCaption('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const ctx = new AudioContext();
      inputCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      sttAnalyserRef.current = analyser;

      const timeBuf = new Uint8Array(analyser.fftSize);
      const tickMeter = () => {
        if (!sttActiveRef.current || !sttAnalyserRef.current) return;
        sttAnalyserRef.current.getByteTimeDomainData(timeBuf);
        let sum = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const v = (timeBuf[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / timeBuf.length);
        if (!mutedRef.current && rms > sttPeakRmsRef.current) {
          sttPeakRmsRef.current = rms;
        }
        const level = mutedRef.current ? 0 : Math.min(1, rms * 5.8);
        setAudioLevel((prev) => prev * 0.65 + level * 0.35);
        levelRafRef.current = requestAnimationFrame(tickMeter);
      };

      sttActiveRef.current = true;
      setStatus('listening');
      levelRafRef.current = requestAnimationFrame(tickMeter);
      launchMediaRecorderSegment();
    } catch {
      setErrorMsg(
        'Microphone access was denied or unavailable. Please allow microphone permission to use Voice-to-Text.'
      );
      cleanupSession();
    }
  };

  const stopAndTranscribeNow = () => {
    if (sttSegmentTimerRef.current) {
      window.clearTimeout(sttSegmentTimerRef.current);
      sttSegmentTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      // Ensure manual stop processes what was spoken even if soft volume
      sttPeakRmsRef.current = Math.max(sttPeakRmsRef.current, 0.05);
      mediaRecorderRef.current.stop();
    }
  };

  // --- Mode 2: Real-Time Gemini Live WebSocket Audio Engine ---
  const schedulePcm24kAudio = (base64Pcm: string) => {
    let ctx = playbackCtxRef.current;
    if (!ctx) {
      ctx = new AudioContext({ sampleRate: 24000 });
      playbackCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.connect(ctx.destination);
      playbackAnalyserRef.current = analyser;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const samples = decodePcm24kToFloat32(base64Pcm);
    if (samples.length === 0) return;

    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (playbackAnalyserRef.current) {
      source.connect(playbackAnalyserRef.current);
    } else {
      source.connect(ctx.destination);
    }

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    setStatus('speaking');

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && wsRef.current?.readyState === WebSocket.OPEN) {
        setStatus('listening');
      }
    };
  };

  const commitDrafts = () => {
    const newEntries: TranscriptTurn[] = [];
    if (userDraftRef.current.trim()) {
      newEntries.push({
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: userDraftRef.current.trim(),
      });
      userDraftRef.current = '';
      setLiveUserCaption('');
    }
    if (aiDraftRef.current.trim()) {
      newEntries.push({
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: aiDraftRef.current.trim(),
      });
      aiDraftRef.current = '';
      setLiveAiCaption('');
    }
    if (newEntries.length > 0) {
      setTurns((prev) => [...prev.slice(-14), ...newEntries]);
    }
  };

  const startGeminiLiveSession = async () => {
    cleanupSession();
    setErrorMsg(null);
    setStatus('connecting');
    userDraftRef.current = '';
    aiDraftRef.current = '';
    setLiveUserCaption('');
    setLiveAiCaption('');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const playbackCtx = new AudioContext({ sampleRate: 24000 });
      playbackCtxRef.current = playbackCtx;
      const outAnalyser = playbackCtx.createAnalyser();
      outAnalyser.fftSize = 256;
      outAnalyser.connect(playbackCtx.destination);
      playbackAnalyserRef.current = outAnalyser;
      nextStartTimeRef.current = playbackCtx.currentTime;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/api/live-voice?voice=${encodeURIComponent(
        voice
      )}&mood=${encodeURIComponent(mood)}&persona=${encodeURIComponent(persona)}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type: string;
            data?: string;
            text?: string;
            message?: string;
            action?: string;
            section?: NavSection;
            autoCapture?: boolean;
            state?: SamayState;
            snapshot?: ToneAdaptationSnapshot;
          };

          if (msg.type === 'ready') {
            liveReadyRef.current = true;
            setDetectedSituation('Live Full-Duplex · Reading your tone');
            setStatus('listening');
          } else if (msg.type === 'tone_adapted' && msg.snapshot) {
            setLiveToneSnapshot(msg.snapshot);
            setAdaptedTone(
              `${msg.snapshot.recommendedStyle.charAt(0).toUpperCase() + msg.snapshot.recommendedStyle.slice(1)} · ${msg.snapshot.emotionalState}`
            );
            setDetectedSituation(msg.snapshot.detectedContext);
          } else if (msg.type === 'audio' && msg.data) {
            schedulePcm24kAudio(msg.data);
          } else if (msg.type === 'interrupted') {
            stopPlaybackQueue();
            commitDrafts();
            setStatus('listening');
          } else if (msg.type === 'input_transcript' && msg.text) {
            userDraftRef.current = (userDraftRef.current + msg.text).trimStart();
            setLiveUserCaption(userDraftRef.current);
          } else if (msg.type === 'output_transcript' && msg.text) {
            aiDraftRef.current = (aiDraftRef.current + msg.text).trimStart();
            setLiveAiCaption(aiDraftRef.current);
          } else if (msg.type === 'jarvis_action') {
            if (msg.state) onStateChange(msg.state);
            if (msg.action === 'toggle_theme') {
              onToggleTheme();
            } else if (msg.action === 'open_camera') {
              cleanupSession();
              onTriggerCamera(Boolean(msg.autoCapture));
            } else if (msg.action === 'navigate' && msg.section) {
              cleanupSession();
              onNavigate(msg.section);
            }
          } else if (msg.type === 'turn_complete') {
            commitDrafts();
            if (activeSourcesRef.current.size === 0) {
              setStatus('listening');
            }
          } else if (msg.type === 'error') {
            liveReadyRef.current = false;
            setErrorMsg(msg.message || 'Live voice stream encountered an error.');
            cleanupSession();
          } else if (msg.type === 'closed') {
            liveReadyRef.current = false;
            commitDrafts();
            cleanupSession();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        liveReadyRef.current = false;
        setErrorMsg('Unable to reach Open Jarvis Live WebSocket. You can retry or switch to Voice-to-Text mode.');
        cleanupSession();
      };

      ws.onclose = () => {
        liveReadyRef.current = false;
        if (wsRef.current === ws) {
          commitDrafts();
          cleanupSession();
        }
      };

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputCtxRef.current = inputCtx;
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (ev) => {
        const channel = ev.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < channel.length; i++) {
          sum += channel[i] * channel[i];
        }
        const rms = Math.sqrt(sum / channel.length);
        inputLevelRef.current = mutedRef.current ? 0 : Math.min(1, rms * 5.2);

        if (mutedRef.current || !liveReadyRef.current) return;
        const activeWs = wsRef.current;
        if (activeWs && activeWs.readyState === WebSocket.OPEN) {
          const base64 = float32ToBase64Pcm16(channel);
          activeWs.send(JSON.stringify({ audio: base64 }));
        }
      };

      source.connect(processor);
      const zeroGain = inputCtx.createGain();
      zeroGain.gain.value = 0;
      processor.connect(zeroGain);
      zeroGain.connect(inputCtx.destination);

      const freqBuf = new Uint8Array(128);
      const tick = () => {
        if (playbackAnalyserRef.current && activeSourcesRef.current.size > 0) {
          playbackAnalyserRef.current.getByteFrequencyData(freqBuf);
          let total = 0;
          for (let i = 0; i < freqBuf.length; i++) total += freqBuf[i];
          outputLevelRef.current = Math.min(1, (total / freqBuf.length / 110) * 1.15);
        } else {
          outputLevelRef.current *= 0.85;
        }
        const combined = Math.max(inputLevelRef.current, outputLevelRef.current);
        setAudioLevel((prev) => prev * 0.65 + combined * 0.35);
        levelRafRef.current = requestAnimationFrame(tick);
      };
      levelRafRef.current = requestAnimationFrame(tick);
    } catch {
      setErrorMsg(
        'Microphone access was denied or unavailable. Please allow microphone access to talk live with SAMAY.'
      );
      cleanupSession();
    }
  };

  const handleStart = () => {
    if (engineMode === 'handsfree-stt') {
      void startHandsFreeSttSession();
    } else {
      void startGeminiLiveSession();
    }
  };

  const toggleMute = () => {
    const next = !isMuted;
    mutedRef.current = next;
    setIsMuted(next);
  };

  const executeTextCommand = async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;

    if (engineMode === 'gemini-live' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ text }));
      setTurns((prev) => [...prev.slice(-14), { id: `u-${Date.now()}`, role: 'user', text }]);
      return;
    }

    // Route text/cheat-sheet phrase directly through the hands-free voice command router
    setTranscribing(true);
    setErrorMsg(null);
    try {
      const res = await samayApi.handsFreeVoice({
        transcript: text,
        speakReply: speakReplies,
        persona,
        mood,
        voiceName: voice,
      });
      onStateChange(res.state);
      if (res.detectedSituation) setDetectedSituation(res.detectedSituation);
      if (res.adaptedTone) setAdaptedTone(res.adaptedTone);
      setLiveAiCaption(res.spokenReply);
      setTurns((prev) => [
        ...prev.slice(-14),
        { id: `u-${Date.now()}`, role: 'user', text },
        { id: `a-${Date.now() + 1}`, role: 'assistant', text: res.spokenReply, intent: res.intent },
      ]);
      if (executeVoiceIntent(res.intent, res.autoCapturePhoto)) {
        return;
      }
      if (res.audioBase64 && res.audioMimeType && speakReplies) {
        const audio = new Audio(`data:${res.audioMimeType};base64,${res.audioBase64}`);
        await audio.play().catch(() => {});
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send command.');
    } finally {
      setTranscribing(false);
    }
  };

  const sendLiveTextNudge = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = textNudge.trim();
    if (!text) return;
    setTextNudge('');
    await executeTextCommand(text);
  };

  // Auto-run command triggered from the global Voice Commands Cheat Sheet modal
  useEffect(() => {
    const phrase = pendingVoiceCommand?.trim();
    if (!phrase) return;
    onConsumePendingVoiceCommand?.();
    void executeTextCommand(phrase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVoiceCommand]);

  const isActive = status !== 'idle';
  const latestCaption =
    liveUserCaption ||
    liveAiCaption ||
    turns[turns.length - 1]?.text ||
    (engineMode === 'handsfree-stt'
      ? 'Tap mic to speak hands-free: set reminders, check inbox, take photos, or vibe code.'
      : 'Tap mic to open real-time Gemini 3.8 Live voice streaming.');

  const statusHeadline = transcribing
    ? 'Transcribing & routing command...'
    : status === 'connecting'
    ? 'Opening audio channel...'
    : status === 'speaking'
    ? 'SAMAY is speaking...'
    : status === 'listening'
    ? isMuted
      ? 'Microphone muted'
      : engineMode === 'handsfree-stt'
      ? continuousMode
        ? 'Continuous Voice-to-Text listening...'
        : 'Recording — tap Send when done'
      : "Go ahead, I'm listening..."
    : engineMode === 'handsfree-stt'
    ? 'Hands-Free MediaRecorder STT Ready'
    : 'Gemini Live Audio Ready';

  const waveBars = [0.42, 0.72, 1, 0.86, 0.58, 0.94, 0.65];

  return (
    <div className="min-h-full flex flex-col justify-between px-3 sm:px-6 py-4 max-w-4xl mx-auto">
      {/* Compact Top Voice Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            cleanupSession();
            onNavigate('home');
          }}
          className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3.5 py-1.5 rounded-xl samay-card text-xs font-medium text-slate-700 dark:text-emerald-100 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back</span>
        </button>

        {/* Engine Mode Switcher: Open Jarvis Live vs Continuous Voice-to-Text */}
        <div className="inline-flex items-center p-1 rounded-xl samay-glass border border-slate-200/75 dark:border-emerald-400/20">
          <button
            type="button"
            onClick={() => {
              cleanupSession();
              setEngineMode('gemini-live');
            }}
            className={`min-h-[38px] md:min-h-[30px] px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              engineMode === 'gemini-live'
                ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-xs'
                : 'text-slate-600 dark:text-emerald-200/80'
            }`}
          >
            <Radio className="w-3 h-3" />
            <span>Open Jarvis Live</span>
          </button>
          <button
            type="button"
            onClick={() => {
              cleanupSession();
              setEngineMode('handsfree-stt');
            }}
            className={`min-h-[38px] md:min-h-[30px] px-3 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
              engineMode === 'handsfree-stt'
                ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 shadow-xs'
                : 'text-slate-600 dark:text-emerald-200/80'
            }`}
          >
            <Mic className="w-3 h-3" />
            <span>Continuous STT</span>
          </button>
        </div>

        {/* Compact Tone Manager, Voice & Commands Cheat Sheet Trigger */}
        <div className="flex flex-wrap items-center gap-1.5">
          <TonePersonalityManager
            state={state}
            liveSnapshot={liveToneSnapshot}
            onStateChange={onStateChange}
            onStyleChanged={(style, directive) => {
              setAdaptedTone(
                style === 'auto'
                  ? 'Auto-Adapt · Open Jarvis × Kopila'
                  : `${style.charAt(0).toUpperCase() + style.slice(1)} style`
              );
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ steerTone: directive }));
              }
            }}
            compact
          />
          <button
            type="button"
            onClick={() => (onOpenVoiceGuide ? onOpenVoiceGuide() : setCommandsOpen(true))}
            title="Voice Commands Cheat Sheet (Press ?)"
            className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-[34px] px-3 py-1 rounded-xl border border-slate-200 dark:border-emerald-400/25 text-xs md:text-[11px] font-medium text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Commands</span>
          </button>
          <select
            value={voice}
            disabled={isActive}
            onChange={(e) => setVoice(e.target.value as VoiceName)}
            aria-label="Select voice persona"
            className="min-h-[44px] md:min-h-[34px] rounded-xl samay-card px-2.5 py-1 text-xs md:text-[11px] font-medium text-slate-700 dark:text-emerald-100 focus:outline-none disabled:opacity-60"
          >
            {VOICES.map((v) => (
              <option key={v.id} value={v.id} className="bg-white dark:bg-[#071D15]">
                {v.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Open Jarvis × Kopila Adaptive Persona Strip */}
      <div className="pt-3 flex flex-col items-center gap-2">
        <div className="flex flex-wrap items-center justify-center gap-1 p-1 rounded-xl bg-slate-200/55 dark:bg-emerald-950/60 border border-slate-200/70 dark:border-emerald-400/15">
          {PERSONAS.map((p) => {
            const active = persona === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPersona(p.id)}
                title={p.description}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-emerald-500 text-slate-950 dark:text-emerald-950 font-semibold shadow-xs'
                    : 'text-slate-600 dark:text-emerald-200/75 hover:text-slate-950 dark:hover:text-emerald-50'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* Clean Unboxed Situational Tone Telemetry */}
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-emerald-200/70">
          <span className="font-medium text-slate-700 dark:text-emerald-100">{adaptedTone}</span>
          <span aria-hidden="true">·</span>
          <span>{detectedSituation}</span>
          {engineMode === 'handsfree-stt' && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setContinuousMode((v) => !v)}
                className="underline underline-offset-2 hover:text-slate-900 dark:hover:text-emerald-100 cursor-pointer"
              >
                Continuous {continuousMode ? 'ON' : 'OFF'}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setSpeakReplies((v) => !v)}
                className="underline underline-offset-2 hover:text-slate-900 dark:hover:text-emerald-100 cursor-pointer"
              >
                Audio {speakReplies ? 'ON' : 'OFF'}
              </button>
            </>
          )}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onTriggerCamera(true)}
            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-emerald-100 cursor-pointer"
          >
            <Camera className="w-3 h-3" />
            <span>Quick Photo</span>
          </button>
        </div>
      </div>

      {/* Compact Center Stage: Reactive Orb + Waveform + Captions */}
      <div className="flex-1 flex flex-col items-center justify-center py-5 text-center space-y-5">
        <p className="text-xs font-medium text-slate-600 dark:text-emerald-200/80 tracking-wide">
          {statusHeadline}
        </p>

        <SamayOrb
          theme={state.settings.theme}
          size="lg"
          level={audioLevel}
          status={status}
          onClick={isActive ? undefined : handleStart}
        />

        {/* Compact Equalizer Bars */}
        <div className="flex items-center justify-center gap-1 h-6" aria-hidden="true">
          {waveBars.map((weight, idx) => {
            const barHeight = isActive
              ? Math.max(5, Math.min(22, 6 + audioLevel * 20 * weight))
              : 5;
            return (
              <span
                key={idx}
                className="w-1 rounded-full bg-[#0E3A5D]/70 dark:bg-emerald-300/85 transition-all duration-100"
                style={{ height: `${barHeight}px` }}
              />
            );
          })}
        </div>

        {/* Spoken Caption */}
        <div className="max-w-lg px-3 space-y-2">
          <h2 className="font-display text-base sm:text-lg font-semibold tracking-tight text-slate-900 dark:text-emerald-50 leading-snug [text-wrap:balance]">
            {latestCaption}
          </h2>
          {errorMsg && (
            <div className="text-xs font-medium text-rose-600 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-xl px-3.5 py-2 space-y-2">
              <p>{errorMsg}</p>
              {engineMode === 'gemini-live' && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setEngineMode('handsfree-stt');
                    void startHandsFreeSttSession();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 text-[11px] font-semibold cursor-pointer"
                >
                  <Repeat className="w-3 h-3" />
                  <span>Switch to Continuous Voice-to-Text</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live Transcript Feed */}
        {turns.length > 0 && (
          <div className="w-full max-w-xl samay-glass rounded-2xl p-3 max-h-40 overflow-y-auto text-left space-y-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-emerald-300/70">
              <Sparkles className="w-3 h-3" />
              <span>Real-Time Transcript</span>
            </div>
            {turns.slice(-6).map((t) => (
              <div
                key={t.id}
                className={`text-xs leading-relaxed ${
                  t.role === 'user'
                    ? 'text-slate-600 dark:text-emerald-200/75'
                    : 'text-slate-900 dark:text-emerald-50 font-medium'
                }`}
              >
                <span className="font-semibold mr-1.5">
                  {t.role === 'user' ? 'You:' : 'SAMAY:'}
                </span>
                <span>{t.text}</span>
                {t.intent && t.intent !== 'chat' && (
                  <span className="ml-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono">
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    {t.intent}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Compact Bottom Controls Dock */}
      <div className="space-y-3 pb-1">
        {showTextBar && (
          <form
            onSubmit={sendLiveTextNudge}
            className="max-w-md mx-auto flex items-center gap-2 samay-glass rounded-2xl px-3 py-1.5"
          >
            <input
              value={textNudge}
              onChange={(e) => setTextNudge(e.target.value)}
              placeholder='Type a command (e.g. "Remind me in 5 min" or "Check mail")...'
              className="flex-1 bg-transparent text-xs text-slate-900 dark:text-emerald-50 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!textNudge.trim() || transcribing}
              aria-label="Send command"
              className="p-1.5 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 disabled:opacity-40 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        )}

        <div className="flex items-center justify-center gap-4">
          {/* Mute Toggle */}
          <button
            type="button"
            disabled={!isActive}
            onClick={toggleMute}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
              !isActive
                ? 'samay-card opacity-45 cursor-not-allowed text-slate-500 dark:text-emerald-200/50'
                : isMuted
                ? 'bg-rose-500 text-white shadow-md'
                : 'samay-card text-slate-700 dark:text-emerald-100 hover:scale-105'
            }`}
          >
            {isMuted ? <MicOff className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {/* Compact Primary Start / Stop Button */}
          {!isActive ? (
            <button
              type="button"
              onClick={handleStart}
              aria-label="Start Voice Interaction"
              className="w-14 h-14 rounded-full flex items-center justify-center bg-gradient-to-br from-[#0E3A5D] via-[#1D4ED8] to-[#38BDF8] dark:from-emerald-400 dark:via-emerald-500 dark:to-teal-600 text-white dark:text-emerald-950 shadow-lg hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            >
              <Mic className="w-6 h-6" />
            </button>
          ) : status === 'connecting' || transcribing ? (
            <button
              type="button"
              onClick={cleanupSession}
              aria-label="Stop"
              className="w-14 h-14 rounded-full flex items-center justify-center bg-amber-500 text-white shadow-lg cursor-pointer"
            >
              <Loader2 className="w-6 h-6 animate-spin" />
            </button>
          ) : engineMode === 'handsfree-stt' && !continuousMode ? (
            <button
              type="button"
              onClick={stopAndTranscribeNow}
              aria-label="Finish speaking and transcribe"
              className="w-14 h-14 rounded-full flex items-center justify-center bg-emerald-500 text-emerald-950 shadow-lg hover:scale-105 transition-transform cursor-pointer"
            >
              <Send className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                commitDrafts();
                cleanupSession();
              }}
              aria-label="Stop voice conversation"
              className="w-14 h-14 rounded-full flex items-center justify-center bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-lg hover:scale-105 active:scale-95 transition-transform cursor-pointer"
            >
              <PhoneOff className="w-5 h-5" />
            </button>
          )}

          {/* Keyboard Toggle */}
          <button
            type="button"
            onClick={() => setShowTextBar((v) => !v)}
            aria-label="Toggle text command input"
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-all hover:scale-105 cursor-pointer ${
              showTextBar
                ? 'bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950'
                : 'samay-card text-slate-700 dark:text-emerald-100'
            }`}
          >
            <Keyboard className="w-4 h-4" />
          </button>
        </div>
      </div>

      <VoiceCommandsOverlay
        open={commandsOpen}
        onClose={() => setCommandsOpen(false)}
        onTryCommand={(phrase) => void executeTextCommand(phrase)}
      />
    </div>
  );
}
