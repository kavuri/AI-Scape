import React, { useEffect, useRef, useState } from 'react';
import { Globe2, Languages, Mic, Square, Volume2 } from 'lucide-react';
import type { IndianLanguageOption } from '../types/garden.ts';

interface VoiceVisionInputProps {
  value: string;
  onChange: (next: string) => void;
  selectedLanguage: IndianLanguageOption;
  onLanguageChange: (lang: IndianLanguageOption) => void;
  onApplyAndEditPhoto?: (spokenPrompt: string) => void;
  canEditPhoto?: boolean;
  isEditingPhoto?: boolean;
}

export const INDIAN_LANGUAGES: IndianLanguageOption[] = [
  { code: 'en', label: 'English (India)', nativeLabel: 'English', bcp47: 'en-IN' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', bcp47: 'hi-IN' },
  { code: 'kn', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', bcp47: 'kn-IN' },
  { code: 'ta', label: 'Tamil', nativeLabel: 'தமிழ்', bcp47: 'ta-IN' },
  { code: 'te', label: 'Telugu', nativeLabel: 'తెలుగు', bcp47: 'te-IN' },
  { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം', bcp47: 'ml-IN' },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी', bcp47: 'mr-IN' },
  { code: 'bn', label: 'Bengali', nativeLabel: 'বাংলা', bcp47: 'bn-IN' },
  { code: 'gu', label: 'Gujarati', nativeLabel: 'ગુજરાતી', bcp47: 'gu-IN' },
  { code: 'pa', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ', bcp47: 'pa-IN' },
];

const VISION_STARTERS = [
  'Thick tropical look with hanging plants',
  'Drought-tolerant modern patio with stone pavers',
  'Fragrant culinary herb & pollinator corner',
  'Low-maintenance zen courtyard with bamboo',
];

function float32ToInt16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToFloat32PCM(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 32768;
  }
  return float32;
}

export const VoiceVisionInput: React.FC<VoiceVisionInputProps> = ({
  value,
  onChange,
  selectedLanguage,
  onLanguageChange,
  onApplyAndEditPhoto,
  canEditPhoto = false,
  isEditingPhoto = false,
}) => {
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [nativeTranscript, setNativeTranscript] = useState<string>('');
  const [translatedTranscript, setTranslatedTranscript] = useState<string>('');
  const [playTranslatedAudio, setPlayTranslatedAudio] = useState<boolean>(true);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const playAudioRef = useRef<boolean>(playTranslatedAudio);
  const valueRef = useRef<string>(value);
  const outputAccRef = useRef<string>('');

  useEffect(() => {
    playAudioRef.current = playTranslatedAudio;
  }, [playTranslatedAudio]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  const stopLiveTranslation = () => {
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // ignore
      }
    });
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    nextStartTimeRef.current = 0;
    setIsLiveActive(false);
    setLiveStatus(null);
  };

  useEffect(() => {
    return () => {
      stopLiveTranslation();
    };
  }, []);

  const scheduleAudioChunk = (base64Pcm: string) => {
    if (!playAudioRef.current) return;
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const float32 = base64ToFloat32PCM(base64Pcm);
    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  };

  const startLiveTranslation = async () => {
    if (isLiveActive) {
      stopLiveTranslation();
      return;
    }

    setLiveStatus('Connecting live voice translator...');
    setNativeTranscript('');
    setTranslatedTranscript('');
    outputAccRef.current = '';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Always translate user's spoken Indian language into clear English for landscaping & editing
      const wsUrl = `${protocol}//${window.location.host}/ws/live-translate?targetLang=en`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setIsLiveActive(true);
        setLiveStatus(`Listening in ${selectedLanguage.label} — speak your landscape changes`);

        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const pcmBase64 = float32ToInt16Base64(e.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: pcmBase64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as {
            ready?: boolean;
            inputTranscript?: string;
            outputTranscript?: string;
            audio?: string;
            interrupted?: boolean;
            error?: string;
          };

          if (msg.error) {
            setLiveStatus(msg.error);
            stopLiveTranslation();
            return;
          }

          if (msg.inputTranscript) {
            setNativeTranscript((prev) => `${prev} ${msg.inputTranscript}`.trim());
          }

          if (msg.outputTranscript) {
            outputAccRef.current = `${outputAccRef.current} ${msg.outputTranscript}`.trim();
            setTranslatedTranscript(outputAccRef.current);
            onChange(outputAccRef.current);
          }

          if (msg.audio) {
            scheduleAudioChunk(msg.audio);
          }

          if (msg.interrupted) {
            activeSourcesRef.current.forEach((s) => {
              try {
                s.stop();
              } catch {
                // ignore
              }
            });
            activeSourcesRef.current = [];
            if (outputCtxRef.current) {
              nextStartTimeRef.current = outputCtxRef.current.currentTime;
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setLiveStatus('Voice translation socket closed. You can type in any Indian language or English below.');
        stopLiveTranslation();
      };

      ws.onclose = () => {
        setIsLiveActive(false);
      };
    } catch {
      setLiveStatus('Microphone access denied. Type your landscape vision in English or your local Indian language.');
      stopLiveTranslation();
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="vision-input" className="text-sm font-semibold text-[#141E18] flex items-center gap-1.5">
          <Languages className="w-4 h-4 text-[#1F5E3B]" />
          <span>05. Speak or Type Landscape Vision</span>
        </label>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4DBD1] bg-[#F8F9F7] px-2.5 min-h-[40px]">
            <Globe2 className="w-3.5 h-3.5 text-[#1F5E3B] shrink-0" />
            <select
              aria-label="Select spoken Indian language"
              value={selectedLanguage.code}
              onChange={(e) => {
                const found = INDIAN_LANGUAGES.find((l) => l.code === e.target.value);
                if (found) onLanguageChange(found);
              }}
              className="bg-transparent text-xs font-medium text-[#141E18] focus:outline-none cursor-pointer py-1.5"
            >
              {INDIAN_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label} ({lang.nativeLabel})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={startLiveTranslation}
            className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isLiveActive
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-[#1F5E3B] text-white hover:bg-[#184C2F]'
            }`}
          >
            {isLiveActive ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop &amp; Apply</span>
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                <span>Speak ({selectedLanguage.nativeLabel})</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isLiveActive && (
        <div className="rounded-xl border border-[#1F5E3B]/30 bg-[#EBF3EE] p-3 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#1F5E3B]">{liveStatus}</span>
            <button
              type="button"
              onClick={() => setPlayTranslatedAudio((p) => !p)}
              className="inline-flex items-center gap-1 text-[#141E18] font-medium hover:underline cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{playTranslatedAudio ? 'Audio Echo On' : 'Muted'}</span>
            </button>
          </div>
          {nativeTranscript && (
            <p className="text-[#141E18]">
              <strong>Heard ({selectedLanguage.nativeLabel}):</strong> {nativeTranscript}
            </p>
          )}
          {translatedTranscript && (
            <p className="text-[#526056]">
              <strong>Translated Vision:</strong> {translatedTranscript}
            </p>
          )}
        </div>
      )}

      {!isLiveActive && liveStatus && (
        <p className="text-xs text-amber-800">{liveStatus}</p>
      )}

      <textarea
        id="vision-input"
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={`Speak in ${selectedLanguage.label} or type here (e.g. "Thick tropical look with hanging plants", "बॉलकनी में लटकने वाले पौधे और लकड़ी की टाइलें")`}
        className="w-full rounded-xl border border-[#D4DBD1] bg-white px-4 py-3 text-sm text-[#141E18] placeholder:text-[#7A877E] focus:outline-none focus:ring-2 focus:ring-[#1F5E3B]/30 focus:border-[#1F5E3B]"
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {VISION_STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => onChange(starter)}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer border ${
                value === starter
                  ? 'bg-[#1F5E3B] text-white border-[#1F5E3B]'
                  : 'bg-white text-[#526056] border-[#E1E5DD] hover:border-[#1F5E3B]/40 hover:text-[#141E18]'
              }`}
            >
              {starter}
            </button>
          ))}
        </div>

        {onApplyAndEditPhoto && canEditPhoto && (
          <button
            type="button"
            disabled={isEditingPhoto || !value.trim()}
            onClick={() => onApplyAndEditPhoto(value)}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-[#1F5E3B] text-[#1F5E3B] bg-white text-xs font-semibold hover:bg-[#EBF3EE] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {isEditingPhoto ? 'Editing Space Photo...' : 'Edit Photo Only'}
          </button>
        )}
      </div>
    </div>
  );
};
