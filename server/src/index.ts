import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { createClient, LiveTranscriptionEvents } from '@deepgram/sdk';
import axios from 'axios';
import { randomUUID } from 'crypto';

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer });

const DEEPGRAM_API_KEY = process.env.DEEPGRAM_API_KEY!;
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY!;

interface Participant {
  ws: WebSocket;
  language: string;
  userId: string;
}

// roomId → Map<userId, Participant>
const rooms = new Map<string, Map<string, Participant>>();

const TTS_VOICES: Record<string, { languageCode: string; name: string }> = {
  en: { languageCode: 'en-US', name: 'en-US-Neural2-F' },
  fr: { languageCode: 'fr-FR', name: 'fr-FR-Neural2-A' },
  es: { languageCode: 'es-ES', name: 'es-ES-Neural2-A' },
};

function sendJSON(ws: WebSocket, msg: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function sendBinary(ws: WebSocket, data: Buffer) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(data);
  }
}

async function translate(text: string, from: string, to: string): Promise<string> {
  const { data } = await axios.post(
    `https://translation.googleapis.com/language/translate/v2?key=${GOOGLE_API_KEY}`,
    { q: text, source: from, target: to, format: 'text' }
  );
  return (data.data.translations[0].translatedText as string);
}

async function synthesize(text: string, language: string): Promise<Buffer> {
  const voice = TTS_VOICES[language] ?? TTS_VOICES['en'];
  const { data } = await axios.post(
    `https://texttospeech.googleapis.com/v1/text:synthesize?key=${GOOGLE_API_KEY}`,
    {
      input: { text },
      voice: { languageCode: voice.languageCode, name: voice.name },
      audioConfig: { audioEncoding: 'MP3', speakingRate: 1.0 },
    }
  );
  return Buffer.from(data.audioContent as string, 'base64');
}

wss.on('connection', (ws) => {
  let roomId: string | null = null;
  let userId: string | null = null;
  let myLanguage: string | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let deepgramConn: any = null;
  let joined = false;
  let audioBuffer: Buffer[] = [];
  let deepgramReady = false;

  function cleanup() {
    if (deepgramConn) {
      try { deepgramConn.finish(); } catch { /* ignore */ }
      deepgramConn = null;
    }
    if (roomId && userId) {
      const room = rooms.get(roomId);
      if (room) {
        room.delete(userId);
        for (const [, p] of room) {
          sendJSON(p.ws, { type: 'partner_left' });
        }
        if (room.size === 0) rooms.delete(roomId);
      }
    }
    joined = false;
  }

  ws.on('message', async (raw: Buffer, isBinary: boolean) => {
    // Binary frames = raw audio chunks from browser MediaRecorder
    if (isBinary) {
      if (!joined) return;
      if (deepgramReady && deepgramConn) {
        deepgramConn.send(raw);
      } else {
        audioBuffer.push(raw);
      }
      return;
    }

    // Text frames = JSON control messages
    try {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;

      if (msg['type'] === 'join' && !joined) {
        const rId = ((msg['roomId'] as string) ?? '').toUpperCase().trim();
        const uId = (msg['userId'] as string) || randomUUID();
        const lang = msg['language'] as string;

        if (!rId || !lang) {
          sendJSON(ws, { type: 'error', message: 'Missing roomId or language' });
          return;
        }

        if (!rooms.has(rId)) rooms.set(rId, new Map());
        const room = rooms.get(rId)!;

        if (room.size >= 2) {
          sendJSON(ws, { type: 'error', message: 'Room is full' });
          return;
        }

        room.set(uId, { ws, language: lang, userId: uId });
        roomId = rId;
        userId = uId;
        myLanguage = lang;
        joined = true;

        const partnerConnected = room.size === 2;
        sendJSON(ws, { type: 'joined', roomId: rId, userId: uId, partnerConnected });

        if (partnerConnected) {
          for (const [, p] of room) {
            sendJSON(p.ws, { type: 'partner_joined' });
          }
        }

        // Open Deepgram streaming connection for this user
        const deepgram = createClient(DEEPGRAM_API_KEY);
        deepgramConn = deepgram.listen.live({
          model: 'nova-2',
          language: lang,
          smart_format: true,
          interim_results: true,
          utterance_end_ms: 1000,
          vad_events: true,
        });

        deepgramConn.on(LiveTranscriptionEvents.Open, () => {
          deepgramReady = true;
          for (const chunk of audioBuffer) {
            deepgramConn.send(chunk);
          }
          audioBuffer = [];
        });

        deepgramConn.on(LiveTranscriptionEvents.Transcript, async (result: {
          channel: { alternatives: { transcript: string }[] };
          is_final: boolean;
        }) => {
          const transcript = result.channel?.alternatives?.[0]?.transcript ?? '';
          if (!transcript.trim()) return;

          const isFinal = result.is_final;

          // Echo transcript back to the speaker for display
          sendJSON(ws, { type: 'transcript', text: transcript, isFinal, isSelf: true });

          if (!isFinal) return;

          // Find partner, translate, TTS, relay
          const room = rooms.get(roomId!);
          if (!room) return;

          for (const [uid, partner] of room) {
            if (uid === userId) continue;
            try {
              const translated = await translate(transcript, myLanguage!, partner.language);
              // Show partner what's being said (in their language)
              sendJSON(partner.ws, { type: 'transcript', text: translated, isFinal: true, isSelf: false });
              // Send TTS audio to partner (mutes original voice — partner hears only this)
              const audio = await synthesize(translated, partner.language);
              sendBinary(partner.ws, audio);
            } catch (err) {
              console.error('Pipeline error:', err);
              sendJSON(ws, { type: 'error', message: 'Translation failed. Check API keys.' });
            }
          }
        });

        deepgramConn.on(LiveTranscriptionEvents.Error, (err: unknown) => {
          console.error('Deepgram error:', err);
          sendJSON(ws, { type: 'error', message: 'Speech recognition error' });
        });

      } else if (msg['type'] === 'leave') {
        cleanup();
        ws.close();
      }
    } catch {
      // Ignore invalid JSON
    }
  });

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

app.get('/health', (_, res) => {
  res.json({ ok: true, activeRooms: rooms.size });
});

const PORT = Number(process.env.PORT) || 8080;
httpServer.listen(PORT, () => {
  console.log(`LangBar server running on port ${PORT}`);
});
