import { useEffect, useRef, useCallback, useState } from 'react';

interface Options {
  enabled: boolean;
  onChunk: (data: ArrayBuffer) => void;
}

export function useAudioCapture({ enabled, onChunk }: Options) {
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Stable ref so ondataavailable never captures a stale onChunk
  const onChunkRef = useRef(onChunk);
  useEffect(() => { onChunkRef.current = onChunk; });

  const stop = useCallback(() => {
    mediaRecorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    mediaRecorderRef.current = null;
    streamRef.current = null;
    setIsCapturing(false);
  }, []);

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg;codecs=opus'
        : '';

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = async (e) => {
        if (e.data.size > 0) {
          const buffer = await e.data.arrayBuffer();
          onChunkRef.current(buffer);
        }
      };

      recorder.start(250); // 250 ms chunks → ~800 ms total latency
      setIsCapturing(true);
      setError(null);
    } catch {
      setError('Microphone access denied. Please allow microphone access and reload.');
    }
  }, []);

  useEffect(() => {
    if (enabled) {
      start();
    } else {
      stop();
    }
    return () => stop();
  }, [enabled, start, stop]);

  return { isCapturing, error };
}
