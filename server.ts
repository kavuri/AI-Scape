import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { parse } from 'node:url';
import next from 'next';
import { WebSocketServer, type WebSocket } from 'ws';
import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';

const hasProductionBuild = fs.existsSync(path.join(process.cwd(), '.next', 'BUILD_ID'));
const dev =
  process.env.npm_lifecycle_event !== 'start' &&
  (!hasProductionBuild ||
    (process.env.NODE_ENV !== 'production' && !process.env.K_SERVICE));
if (!dev) {
  (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
}
const hostname = '0.0.0.0';
const port = Number(process.env.PORT || 3000);

const nextApp = next({ dev, hostname, port });
const handle = nextApp.getRequestHandler();

// Lazily create dedicated v1beta Gemini client for Multimodal Live API
function getLiveAi(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface ClientLiveFrame {
  type: 'init' | 'audio' | 'image' | 'text' | 'stop';
  data?: string;
  mimeType?: string;
  text?: string;
  city?: string;
  lightCondition?: string;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function attachGeminiLiveSession(ws: WebSocket) {
  const liveAi = getLiveAi();
  if (!liveAi) {
    sendJson(ws, {
      type: 'error',
      message:
        'GEMINI_API_KEY is missing on the server. Add GEMINI_API_KEY in Settings > Secrets to use Live Voice Studio.',
    });
    ws.close();
    return;
  }

  let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let closed = false;

  const openSession = async (city?: string, lightCondition?: string) => {
    if (liveSession || closed) return;

    const systemText = [
      'You are AI Scape Voice Studio, a warm, knowledgeable balcony and interior garden architect.',
      'The user is talking with you live to fine-tune their balcony or room garden design—such as plant swaps, hanging vs railing arrangements, lighting mood, terracotta vs ceramic planters, pet-safe choices, or budget adjustments.',
      'Understand and respond naturally in whichever language the user speaks (including English, Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, or other languages).',
      'Keep spoken responses concise, practical, and conversational (2 to 4 sentences per turn) so the user can iteratively refine their space and then apply the changes to their visual canvas.',
      city ? `User city/region: ${city}.` : '',
      lightCondition ? `Estimated light condition: ${lightCondition}.` : '',
    ]
      .filter(Boolean)
      .join(' ');

    try {
      liveSession = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: 'Aoede',
              },
            },
          },
          systemInstruction: {
            parts: [{ text: systemText }],
          },
        },
        callbacks: {
          onopen: () => {
            sendJson(ws, { type: 'ready' });
          },
          onmessage: (msg: LiveServerMessage) => {
            if (closed) return;
            const sc = msg.serverContent;
            if (!sc) return;

            if (sc.interrupted) {
              sendJson(ws, { type: 'interrupted' });
            }

            if (sc.inputTranscription?.text) {
              sendJson(ws, {
                type: 'inputTranscript',
                text: sc.inputTranscription.text,
              });
            }

            if (sc.outputTranscription?.text) {
              sendJson(ws, {
                type: 'outputTranscript',
                text: sc.outputTranscription.text,
              });
            }

            const parts = sc.modelTurn?.parts || [];
            for (const part of parts) {
              if (
                part.inlineData?.data &&
                part.inlineData.mimeType?.startsWith('audio/pcm')
              ) {
                sendJson(ws, {
                  type: 'audio',
                  data: part.inlineData.data,
                  mimeType: part.inlineData.mimeType,
                });
              }
            }

            if (sc.turnComplete) {
              sendJson(ws, { type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            const msgText =
              err instanceof Error
                ? err.message
                : 'Gemini Live audio connection error.';
            sendJson(ws, { type: 'error', message: msgText });
          },
          onclose: () => {
            if (!closed) {
              sendJson(ws, { type: 'closed' });
            }
          },
        },
      });
    } catch (err) {
      const msgText =
        err instanceof Error
          ? err.message
          : 'Unable to open Gemini Live voice session.';
      sendJson(ws, { type: 'error', message: msgText });
      ws.close();
    }
  };

  ws.on('message', async (raw) => {
    try {
      const frame = JSON.parse(raw.toString()) as ClientLiveFrame;

      if (frame.type === 'init') {
        await openSession(frame.city, frame.lightCondition);
        if (liveSession && frame.data) {
          liveSession.sendRealtimeInput({
            media: {
              data: frame.data,
              mimeType: frame.mimeType || 'image/jpeg',
            },
          });
        }
        return;
      }

      if (!liveSession) {
        await openSession();
      }
      if (!liveSession) return;

      if (frame.type === 'audio' && frame.data) {
        liveSession.sendRealtimeInput({
          audio: {
            data: frame.data,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (frame.type === 'image' && frame.data) {
        liveSession.sendRealtimeInput({
          media: {
            data: frame.data,
            mimeType: frame.mimeType || 'image/jpeg',
          },
        });
      } else if (frame.type === 'text' && frame.text) {
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: frame.text }] }],
          turnComplete: true,
        });
      } else if (frame.type === 'stop') {
        liveSession.close();
        liveSession = null;
      }
    } catch (err) {
      sendJson(ws, {
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Invalid Live session message.',
      });
    }
  });

  ws.on('close', () => {
    closed = true;
    try {
      liveSession?.close();
    } catch {
      // ignore close errors
    }
    liveSession = null;
  });
}

const SW_CLEANUP_SCRIPT = `
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {}
    try {
      await self.registration.unregister();
    } catch {}
    try {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        if ('navigate' in client) {
          client.navigate(client.url);
        }
      }
    } catch {}
  })());
});
`;

const LEGACY_VITE_RECOVERY_SCRIPT = `
(async () => {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  window.location.replace(window.location.href);
})();
`;

let nextReadyError: unknown = null;
let nextReadyPromise: Promise<void> | null = null;
let plantSpeciesBootstrapTriggered = false;

function triggerPlantSpeciesBootstrapOnce(): void {
  if (plantSpeciesBootstrapTriggered) return;
  if (!process.env.SQL_HOST || !process.env.SQL_DB_NAME) return;
  plantSpeciesBootstrapTriggered = true;
  import('./src/db/bootstrap.ts')
    .then(({ ensurePlantSpeciesBootstrapped }) => ensurePlantSpeciesBootstrapped())
    .catch((err) => {
      console.error('Lazy plant_species server bootstrap error:', err);
    });
}

function ensureNextPrepared(): Promise<void> {
  if (!nextReadyPromise) {
    nextReadyPromise = nextApp.prepare().catch((err) => {
      nextReadyError = err;
      console.error('Failed to prepare Next.js app:', err);
    });
  }
  return nextReadyPromise;
}

const httpServer = http.createServer(async (req, res) => {
  const parsedUrl = parse(req.url || '/', true);
  const pathname = parsedUrl.pathname || '/';

  // Fast Cloud Run health/readiness endpoint
  if (pathname === '/healthz' || pathname === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // Clean up any legacy Vite PWA Service Worker cached in the user's browser
  if (pathname === '/sw.js' || pathname === '/dev-sw.js') {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Service-Worker-Allowed': '/',
    });
    res.end(SW_CLEANUP_SCRIPT);
    return;
  }

  // If an old cached Vite index.html loads /src/main.tsx or /registerSW.js,
  // automatically unregister the stale SW, clear caches, and reload into Next.js
  if (
    pathname === '/src/main.tsx' ||
    pathname === '/registerSW.js' ||
    pathname === '/@vite/client' ||
    (pathname.startsWith('/assets/') && pathname.endsWith('.js'))
  ) {
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    });
    res.end(LEGACY_VITE_RECOVERY_SCRIPT);
    return;
  }

  await ensureNextPrepared();
  if (nextReadyError) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Next.js failed to initialize.');
    return;
  }

  // Trigger idempotent plant_species upload lazily on first real traffic (skips if already uploaded)
  if (!pathname.startsWith('/_next/') && !pathname.startsWith('/__nextjs')) {
    triggerPlantSpeciesBootstrapOnce();
  }

  // Prevent Next.js 16 dev cross-origin guard from 403-ing /_next/* assets
  // inside AI Studio's cross-site preview iframe (which is already auth-gated by Nginx)
  if (
    dev &&
    (pathname.startsWith('/_next/') || pathname.startsWith('/__nextjs'))
  ) {
    if (req.headers['origin'] === 'null') {
      delete req.headers['origin'];
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      req.headers['sec-fetch-site'] = 'same-origin';
    }
  }

  handle(req, res, parsedUrl);
});

const wss = new WebSocketServer({ noServer: true });

httpServer.on('upgrade', (req, socket, head) => {
  const { pathname } = parse(req.url || '/', false);
  if (pathname === '/ws/live') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  }
  // Never destroy sockets for unhandled paths so Next.js HMR upgrades work cleanly
});

wss.on('connection', (ws) => {
  void attachGeminiLiveSession(ws);
});

httpServer.listen(port, hostname, () => {
  console.log(`AI Scape server listening on http://${hostname}:${port}`);
  setImmediate(() => {
    void ensureNextPrepared();
  });
});
