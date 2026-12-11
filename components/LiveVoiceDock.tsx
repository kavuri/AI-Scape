'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Mic,
  MicOff,
  Sparkles,
  Volume2,
  X,
  AlertCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LiveVoiceDockProps {
  open: boolean;
  onClose: () => void;
  activeCity: string;
  activeLightCondition: string;
  activeImageBase64?: string;
  activeImageMimeType?: string;
  onApplyVoiceNotes: (prompt: string) => void;
}

interface TranscriptLine {
  id: string;
  speaker: 'user' | 'designer';
  text: string;
}

function downsampleTo16k(
  buffer: Float32Array,
  inputSampleRate: number
): Int16Array {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const pcm = new Int16Array(buffer.length);
    for (let i = 0; i < buffer.length; i++) {
      const s = Math.max(-1, Math.min(1, buffer[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return pcm;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.floor(buffer.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (
      let i = offsetBuffer;
      i < nextOffsetBuffer && i < buffer.length;
      i++
    ) {
      accum += buffer[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(len / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function LiveVoiceDock({
  open,
  onClose,
  activeCity,
  activeLightCondition,
  activeImageBase64,
  activeImageMimeType,
  onApplyVoiceNotes,
}: LiveVoiceDockProps) {
  const [status, setStatus] = useState<
    'idle' | 'connecting' | 'live' | 'error'
  >('idle');
  const [muted, setMuted] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const mutedRef = useRef(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    activeSourcesRef.current.clear();
    if (playbackCtxRef.current) {
      nextStartTimeRef.current = playbackCtxRef.current.currentTime;
    }
    setIsSpeaking(false);
  }, []);

  const schedulePcmAudio = useCallback((base64Data: string) => {
    if (!playbackCtxRef.current) {
      playbackCtxRef.current = new AudioContext({ sampleRate: 24000 });
      nextStartTimeRef.current = playbackCtxRef.current.currentTime;
    }
    const ctx = playbackCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const floats = base64Pcm24kToFloat32(base64Data);
    if (floats.length === 0) return;

    const audioBuffer = ctx.createBuffer(1, floats.length, 24000);
    audioBuffer.copyToChannel(new Float32Array(floats), 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + audioBuffer.duration;
    activeSourcesRef.current.add(source);
    setIsSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsSpeaking(false);
      }
    };

    source.start(startAt);
  }, []);

  const teardown = useCallback(() => {
    stopPlayback();

    try {
      processorRef.current?.disconnect();
    } catch {
      // ignore
    }
    processorRef.current = null;

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (captureCtxRef.current) {
      void captureCtxRef.current.close();
      captureCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    setStatus('idle');
  }, [stopPlayback]);

  const appendTranscript = useCallback(
    (speaker: 'user' | 'designer', text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      setTranscript((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.speaker === speaker) {
          const merged = `${last.text} ${cleaned}`.replace(/\s+/g, ' ').trim();
          return [...prev.slice(0, -1), { ...last, text: merged }];
        }
        return [
          ...prev,
          { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, speaker, text: cleaned },
        ];
      });
    },
    []
  );

  const startVoiceSession = useCallback(async () => {
    setErrorMsg(null);
    setStatus('connecting');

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

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            city: activeCity,
            lightCondition: activeLightCondition,
            data: activeImageBase64,
            mimeType: activeImageMimeType,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            type: string;
            data?: string;
            text?: string;
            message?: string;
          };

          if (msg.type === 'ready') {
            setStatus('live');
            const captureCtx = new AudioContext();
            captureCtxRef.current = captureCtx;
            const source = captureCtx.createMediaStreamSource(stream);
            const processor = captureCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
              const input = e.inputBuffer.getChannelData(0);
              const pcm16 = downsampleTo16k(input, captureCtx.sampleRate);
              ws.send(
                JSON.stringify({
                  type: 'audio',
                  data: int16ToBase64(pcm16),
                })
              );
            };

            source.connect(processor);
            processor.connect(captureCtx.destination);
          } else if (msg.type === 'audio' && msg.data) {
            schedulePcmAudio(msg.data);
          } else if (msg.type === 'interrupted') {
            stopPlayback();
          } else if (msg.type === 'inputTranscript' && msg.text) {
            appendTranscript('user', msg.text);
          } else if (msg.type === 'outputTranscript' && msg.text) {
            appendTranscript('designer', msg.text);
          } else if (msg.type === 'error') {
            setErrorMsg(msg.message || 'Live voice session encountered an error.');
            setStatus('error');
          } else if (msg.type === 'closed') {
            setStatus('idle');
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        setErrorMsg('Unable to connect to the live voice studio WebSocket.');
        setStatus('error');
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'error' ? 'error' : 'idle'));
      };
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Microphone access was denied. Enable microphone permission to talk with AI Scape.'
      );
      setStatus('error');
      teardown();
    }
  }, [
    activeCity,
    activeLightCondition,
    activeImageBase64,
    activeImageMimeType,
    appendTranscript,
    schedulePcmAudio,
    stopPlayback,
    teardown,
  ]);

  useEffect(() => {
    if (!open) {
      teardown();
    }
    return () => {
      teardown();
    };
  }, [open, teardown]);

  if (!open) return null;

  const userSpokenNotes = transcript
    .filter((line) => line.speaker === 'user')
    .map((line) => line.text)
    .join(' ')
    .trim();

  const handleApplyToCanvas = () => {
    if (!userSpokenNotes) return;
    const prompt = `Fine-tune my balcony design based on our live voice consultation: ${userSpokenNotes}`;
    teardown();
    onApplyVoiceNotes(prompt);
    onClose();
  };

  return (
    <div className="border-b border-[#E4DFD4] bg-[#172D22] text-[#F6F4EE] px-4 py-3.5 shadow-sm">
      <div className="mx-auto max-w-4xl flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#244735] text-[#D8E9DF]">
              <AudioLines className="h-4.5 w-4.5" />
            </div>
            <div>
              <p className="text-sm font-semibold tracking-tight text-white">
                Voice Fine-Tuning Studio
              </p>
              <p className="text-xs text-[#BFD3C7]">
                {status === 'live'
                  ? isSpeaking
                    ? 'AI Scape architect is speaking — interrupt anytime'
                    : 'Listening live in English or Indian regional languages'
                  : status === 'connecting'
                    ? 'Opening real-time Gemini Multimodal Live session...'
                    : 'Talk naturally to refine plant picks, lighting, pots, or budget'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {status === 'live' ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  onClick={() => setMuted((m) => !m)}
                  className="bg-[#244735] text-white hover:bg-[#2F5943]"
                >
                  {muted ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" /> Unmute
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" /> Mute Mic
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  onClick={teardown}
                >
                  End Call
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="accent"
                disabled={status === 'connecting'}
                onClick={startVoiceSession}
              >
                <Mic className="h-3.5 w-3.5" />
                {status === 'connecting' ? 'Connecting...' : 'Start Live Voice'}
              </Button>
            )}

            <button
              type="button"
              onClick={() => {
                teardown();
                onClose();
              }}
              aria-label="Close voice studio"
              className="rounded-lg p-1.5 text-[#BFD3C7] hover:bg-[#244735] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl bg-[#3B211E] border border-[#6E342D] px-3 py-2 text-xs text-[#FCD7D2]">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {transcript.length > 0 && (
          <div className="rounded-xl bg-[#112219] border border-[#254534] p-3 space-y-2 max-h-36 overflow-y-auto">
            {transcript.map((line) => (
              <div key={line.id} className="text-xs leading-relaxed">
                <span className="font-semibold uppercase tracking-wider text-[10px] mr-2 text-[#8AB79E]">
                  {line.speaker === 'user' ? 'You' : 'AI Scape'}
                </span>
                <span className="text-[#E9EFEA]">{line.text}</span>
              </div>
            ))}
          </div>
        )}

        {userSpokenNotes && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="flex items-center gap-1.5 text-xs text-[#BFD3C7]">
              <Volume2 className="h-3.5 w-3.5" />
              Ready to render your spoken changes into the visual canvas
            </span>
            <Button
              type="button"
              size="sm"
              variant="accent"
              onClick={handleApplyToCanvas}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Apply Voice Notes to Canvas
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
