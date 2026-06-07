import { useRef, useCallback, useState } from 'react';

export function useAudioQueue() {
  const queue = useRef<ArrayBuffer[]>([]);
  const playing = useRef(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const playNext = useCallback(() => {
    if (queue.current.length === 0) {
      playing.current = false;
      setIsPlaying(false);
      return;
    }
    playing.current = true;
    setIsPlaying(true);

    const buffer = queue.current.shift()!;
    const blob = new Blob([buffer], { type: 'audio/mp3' });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);

    const done = () => {
      URL.revokeObjectURL(url);
      playNext();
    };

    audio.onended = done;
    audio.onerror = done;
    audio.play().catch(done);
  }, []);

  const enqueue = useCallback(
    (buffer: ArrayBuffer) => {
      queue.current.push(buffer);
      if (!playing.current) playNext();
    },
    [playNext]
  );

  return { enqueue, isPlaying };
}
