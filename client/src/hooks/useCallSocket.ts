import { useEffect, useRef, useCallback, useState } from 'react';

export interface TranscriptEntry {
  id: string;
  text: string;
  isSelf: boolean;
  isFinal: boolean;
  timestamp: number;
}

interface CallSocketOptions {
  roomId: string;
  userId: string;
  language: string;
  wsUrl: string;
  onAudio: (data: ArrayBuffer) => void;
  onPartnerJoined: () => void;
  onPartnerLeft: () => void;
  onTranscript: (entry: Omit<TranscriptEntry, 'id' | 'timestamp'>) => void;
  onError: (message: string) => void;
}

export function useCallSocket({
  roomId,
  userId,
  language,
  wsUrl,
  onAudio,
  onPartnerJoined,
  onPartnerLeft,
  onTranscript,
  onError,
}: CallSocketOptions) {
  const wsRef = useRef<WebSocket | null>(null);
  const [connected, setConnected] = useState(false);

  // Keep callbacks in a ref so the WebSocket handler never captures stale closures
  const cbRef = useRef({ onAudio, onPartnerJoined, onPartnerLeft, onTranscript, onError });
  useEffect(() => {
    cbRef.current = { onAudio, onPartnerJoined, onPartnerLeft, onTranscript, onError };
  });

  const sendAudio = useCallback((data: ArrayBuffer) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }, []);

  const disconnect = useCallback(() => {
    wsRef.current?.close();
  }, []);

  useEffect(() => {
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;
    ws.binaryType = 'arraybuffer';

    ws.onopen = () => {
      setConnected(true);
      ws.send(JSON.stringify({ type: 'join', roomId, userId, language }));
    };

    ws.onclose = () => setConnected(false);
    ws.onerror = () => {
      setConnected(false);
      cbRef.current.onError('Connection lost. Please refresh.');
    };

    ws.onmessage = (event) => {
      if (event.data instanceof ArrayBuffer) {
        cbRef.current.onAudio(event.data);
        return;
      }
      try {
        const msg = JSON.parse(event.data as string) as Record<string, unknown>;
        switch (msg['type']) {
          case 'joined':
            if (msg['partnerConnected']) cbRef.current.onPartnerJoined();
            break;
          case 'partner_joined':
            cbRef.current.onPartnerJoined();
            break;
          case 'partner_left':
            cbRef.current.onPartnerLeft();
            break;
          case 'transcript':
            cbRef.current.onTranscript({
              text: msg['text'] as string,
              isSelf: msg['isSelf'] as boolean,
              isFinal: msg['isFinal'] as boolean,
            });
            break;
          case 'error':
            cbRef.current.onError(msg['message'] as string);
            break;
        }
      } catch {
        // ignore malformed frames
      }
    };

    return () => ws.close();
    // Only run once — wsUrl/roomId/language don't change mid-call
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { connected, sendAudio, disconnect };
}
