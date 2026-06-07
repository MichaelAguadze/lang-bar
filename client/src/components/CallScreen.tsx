'use client';

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Mic, MicOff, PhoneOff, Copy, Check } from 'lucide-react';
import { useCallSocket, TranscriptEntry } from '@/hooks/useCallSocket';
import { useAudioCapture } from '@/hooks/useAudioCapture';
import { useAudioQueue } from '@/hooks/useAudioQueue';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  fr: 'French',
  es: 'Spanish',
};

type CallStatus = 'connecting' | 'waiting' | 'connected' | 'disconnected';

interface Props {
  roomId: string;
  language: string;
}

export default function CallScreen({ roomId, language }: Props) {
  const router = useRouter();
  const userId = useMemo(() => crypto.randomUUID(), []);
  const wsUrl = process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:8080';

  const [status, setStatus] = useState<CallStatus>('connecting');
  const [muted, setMuted] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  const { enqueue: enqueueAudio, isPlaying } = useAudioQueue();

  const handleTranscript = useCallback(
    (entry: Omit<TranscriptEntry, 'id' | 'timestamp'>) => {
      setTranscripts((prev) => {
        if (!entry.isFinal) {
          // Update the last interim entry for the same speaker in place
          const lastIdx = prev.findLastIndex((e) => e.isSelf === entry.isSelf && !e.isFinal);
          if (lastIdx !== -1) {
            const updated = [...prev];
            updated[lastIdx] = { ...updated[lastIdx], text: entry.text };
            return updated;
          }
        }
        return [
          ...prev,
          { ...entry, id: crypto.randomUUID(), timestamp: Date.now() },
        ];
      });
    },
    []
  );

  const { connected, sendAudio, disconnect } = useCallSocket({
    roomId,
    userId,
    language,
    wsUrl,
    onAudio: enqueueAudio,
    onPartnerJoined: () => setStatus('connected'),
    onPartnerLeft: () => setStatus('waiting'),
    onTranscript: handleTranscript,
    onError: (msg) => setError(msg),
  });

  useEffect(() => {
    if (connected && status === 'connecting') setStatus('waiting');
    if (!connected) setStatus('disconnected');
  }, [connected, status]);

  const { isCapturing, error: micError } = useAudioCapture({
    enabled: connected && status === 'connected' && !muted,
    onChunk: sendAudio,
  });

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts]);

  const hangUp = () => {
    disconnect();
    router.push('/');
  };

  const copyCode = async () => {
    await navigator.clipboard.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const myTranscripts = transcripts.filter((t) => t.isSelf && t.isFinal);
  const partnerTranscripts = transcripts.filter((t) => !t.isSelf && t.isFinal);
  const interimSelf = transcripts.findLast((t) => t.isSelf && !t.isFinal);

  const statusConfig: Record<CallStatus, { label: string; color: string; dot: string }> = {
    connecting: { label: 'Connecting…', color: 'text-yellow-400', dot: 'bg-yellow-400' },
    waiting: { label: 'Waiting for partner…', color: 'text-yellow-400', dot: 'bg-yellow-400 animate-pulse' },
    connected: { label: 'Connected', color: 'text-emerald-400', dot: 'bg-emerald-400 animate-pulse' },
    disconnected: { label: 'Disconnected', color: 'text-red-400', dot: 'bg-red-500' },
  };
  const sc = statusConfig[status];

  return (
    <div className="min-h-screen bg-slate-950 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 px-5 py-3 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <span className="text-white font-semibold">LangBar</span>
          <div className="h-4 w-px bg-slate-700" />
          <button
            onClick={copyCode}
            className="flex items-center gap-1.5 text-slate-400 hover:text-white transition-colors"
          >
            <span className="font-mono tracking-widest text-sm">{roomId}</span>
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${sc.dot}`} />
          <span className={`text-xs ${sc.color}`}>{sc.label}</span>
        </div>
      </header>

      {/* Waiting overlay */}
      {status === 'waiting' && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm">
          <div className="text-center space-y-3">
            <div className="w-12 h-12 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin mx-auto" />
            <p className="text-white font-medium">Waiting for partner to join</p>
            <p className="text-slate-400 text-sm">
              Share room code <span className="font-mono text-white bg-slate-800 px-2 py-0.5 rounded">{roomId}</span>
            </p>
          </div>
        </div>
      )}

      {/* Transcript panels */}
      <div className="flex-1 flex gap-3 p-4 overflow-hidden min-h-0">
        {/* You */}
        <div className="flex-1 flex flex-col bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between shrink-0">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              You · {LANGUAGE_NAMES[language]}
            </span>
            {isCapturing && !muted && (
              <span className="flex items-center gap-1.5 text-xs text-indigo-400">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse" />
                listening
              </span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {myTranscripts.map((t) => (
              <p key={t.id} className="text-slate-200 text-sm leading-relaxed">
                {t.text}
              </p>
            ))}
            {interimSelf && (
              <p className="text-slate-500 text-sm leading-relaxed italic">{interimSelf.text}</p>
            )}
            {myTranscripts.length === 0 && !interimSelf && (
              <p className="text-slate-600 text-sm italic mt-2">
                {status === 'connected' ? 'Start speaking…' : 'Waiting…'}
              </p>
            )}
            <div ref={transcriptEndRef} />
          </div>
        </div>

        {/* Partner */}
        <div className="flex-1 flex flex-col bg-slate-900 rounded-xl border border-slate-800 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between shrink-0">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Partner · {LANGUAGE_NAMES[language]}
            </span>
            {isPlaying && (
              <span className="flex items-center gap-1.5 text-xs text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                speaking
              </span>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            {partnerTranscripts.map((t) => (
              <p key={t.id} className="text-slate-200 text-sm leading-relaxed">
                {t.text}
              </p>
            ))}
            {partnerTranscripts.length === 0 && (
              <p className="text-slate-600 text-sm italic mt-2">
                {status === 'connected'
                  ? "Partner’s translated speech will appear here…"
                  : 'Partner not yet connected'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Error banner */}
      {(error || micError) && (
        <div className="mx-4 mb-2 px-4 py-2 bg-red-950 border border-red-800 rounded-lg text-red-300 text-sm">
          {error ?? micError}
        </div>
      )}

      {/* Controls */}
      <div className="border-t border-slate-800 px-4 py-5 flex items-center justify-center gap-6 shrink-0">
        {/* Mute */}
        <button
          onClick={() => setMuted((m) => !m)}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition-all ${
            muted
              ? 'bg-red-600 hover:bg-red-500'
              : 'bg-slate-700 hover:bg-slate-600'
          }`}
          title={muted ? 'Unmute' : 'Mute'}
        >
          {muted ? (
            <MicOff className="w-5 h-5 text-white" />
          ) : (
            <Mic className="w-5 h-5 text-white" />
          )}
        </button>

        {/* Hang up */}
        <button
          onClick={hangUp}
          className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 active:scale-95 flex items-center justify-center transition-all shadow-lg shadow-red-900/40"
          title="End call"
        >
          <PhoneOff className="w-7 h-7 text-white" />
        </button>

        {/* Spacer to balance the layout */}
        <div className="w-12 h-12" />
      </div>
    </div>
  );
}
