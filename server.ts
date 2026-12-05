import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  analyzeSpacePhoto,
  editSpaceWithLandscape,
  generateLandscapeRecommendations,
  liveAi,
  lookupOrDiscoverRegion,
  searchLocationsByQuery,
  transcribeAudioVision,
} from './server/geminiService.ts';
import { listCachedRegions } from './server/vendorCache.ts';
import {
  deleteSavedDesign,
  listSavedDesigns,
  upsertSavedDesign,
} from './server/designStore.ts';
import type {
  LightCondition,
  RegionalProfile,
  SavedDesign,
  SpaceAnalysis,
} from './src/types/garden.ts';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = 3000;

  app.use(express.json({ limit: '20mb' }));

  // Analyze uploaded or captured photo for dimensions, lighting & zones
  app.post('/api/analyze-space', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };
      if (!imageBase64 || !mimeType) {
        return res.status(400).json({ error: 'Missing imageBase64 or mimeType.' });
      }
      const analysis = await analyzeSpacePhoto(imageBase64, mimeType);
      return res.json({ analysis });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to analyze space photo.';
      console.error('Error in /api/analyze-space:', err);
      return res.status(500).json({ error: message });
    }
  });

  // Search neighborhoods / cities using Google Maps Grounding
  app.post('/api/locations/search', async (req, res) => {
    try {
      const { query, lat, lng } = req.body as {
        query?: string;
        lat?: number;
        lng?: number;
      };
      if (!query || !query.trim()) {
        return res.status(400).json({ error: 'Location search query is required.' });
      }
      const result = await searchLocationsByQuery({ query, lat, lng });
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Location search failed.';
      console.error('Error in /api/locations/search:', err);
      return res.status(500).json({ error: message });
    }
  });

  // Lookup regional climate & local nursery vendor cache (Google Search + Google Maps Grounding)
  app.post('/api/vendors/lookup', async (req, res) => {
    try {
      const { regionQuery, lat, lng, forceRefresh } = req.body as {
        regionQuery?: string;
        lat?: number;
        lng?: number;
        forceRefresh?: boolean;
      };
      const profile = await lookupOrDiscoverRegion({
        regionQuery,
        lat,
        lng,
        forceRefresh,
      });
      return res.json({ profile });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to lookup regional vendors.';
      console.error('Error in /api/vendors/lookup:', err);
      return res.status(500).json({ error: message });
    }
  });

  // Inspect all cached regional vendor profiles
  app.get('/api/vendors/cache', (_req, res) => {
    try {
      const regions = listCachedRegions();
      return res.json({ regions });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load vendor cache.';
      return res.status(500).json({ error: message });
    }
  });

  // Generate 3 tailored landscape recommendations
  app.post('/api/recommend', async (req, res) => {
    try {
      const { space, lightCondition, regionProfile, userVision } = req.body as {
        space?: SpaceAnalysis;
        lightCondition?: LightCondition;
        regionProfile?: RegionalProfile;
        userVision?: string;
      };

      if (!space || !lightCondition || !regionProfile) {
        return res.status(400).json({
          error: 'Space dimensions, light condition, and regional vendor profile are required.',
        });
      }

      const recommendations = await generateLandscapeRecommendations({
        space,
        lightCondition,
        regionProfile,
        userVision: userVision ?? '',
      });
      return res.json({ recommendations });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate recommendations.';
      console.error('Error in /api/recommend:', err);
      return res.status(500).json({ error: message });
    }
  });

  // Edit space photo with landscape elements via gemini-nano-banana-2.1
  app.post('/api/edit-landscape-image', async (req, res) => {
    try {
      const {
        imageBase64,
        mimeType,
        userVision,
        regionLabel,
        climateSummary,
        lightCondition,
        areaSqFt,
        designTitle,
        keyItems,
      } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        userVision?: string;
        regionLabel?: string;
        climateSummary?: string;
        lightCondition?: LightCondition;
        areaSqFt?: number;
        designTitle?: string;
        keyItems?: string[];
      };

      if (!imageBase64 || !mimeType) {
        return res.status(400).json({ error: 'Space photo is required to render the landscape edit.' });
      }

      const result = await editSpaceWithLandscape({
        imageBase64,
        mimeType,
        userVision: userVision ?? '',
        regionLabel: regionLabel ?? 'Local Region',
        climateSummary: climateSummary ?? '',
        lightCondition: lightCondition ?? 'medium',
        areaSqFt: areaSqFt ?? 40,
        designTitle,
        keyItems,
      });

      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to edit space photo.';
      console.error('Error in /api/edit-landscape-image:', err);
      const isPaidKeyIssue =
        message.includes('PERMISSION_DENIED') ||
        message.includes('API_KEY_INVALID') ||
        message.includes('RESOURCE_EXHAUSTED') ||
        message.includes('403') ||
        message.includes('429');
      return res.status(isPaidKeyIssue ? 402 : 500).json({
        error: isPaidKeyIssue
          ? 'Photo editing with gemini-nano-banana-2.1 requires a billing-enabled API key in Settings > Secrets.'
          : message,
      });
    }
  });

  // Transcribe spoken audio landscape vision using gemini-3.5-transcribe
  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType, languageHint } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        languageHint?: string;
      };
      if (!audioBase64 || !mimeType) {
        return res.status(400).json({ error: 'Missing audioBase64 or mimeType.' });
      }
      const transcript = await transcribeAudioVision(audioBase64, mimeType, languageHint);
      return res.json({ transcript });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to transcribe audio.';
      console.error('Error in /api/transcribe:', err);
      return res.status(500).json({ error: message });
    }
  });

  // Saved Designs persistence endpoints
  app.get('/api/designs', (_req, res) => {
    try {
      const designs = listSavedDesigns();
      return res.json({ designs });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load saved designs.';
      return res.status(500).json({ error: message });
    }
  });

  app.post('/api/designs', (req, res) => {
    try {
      const { design } = req.body as { design?: SavedDesign };
      if (!design || !design.id) {
        return res.status(400).json({ error: 'Valid SavedDesign payload is required.' });
      }
      const designs = upsertSavedDesign(design);
      return res.json({ designs });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save design.';
      return res.status(500).json({ error: message });
    }
  });

  app.delete('/api/designs/:id', (req, res) => {
    try {
      const designs = deleteSavedDesign(req.params.id);
      return res.json({ designs });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to delete design.';
      return res.status(500).json({ error: message });
    }
  });

  // Live Speech-to-Speech Translation WebSocket Bridge (gemini-4-live-translate on v1beta)
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url ?? '';
    if (!reqUrl.startsWith('/ws/live-translate')) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', async (clientWs, req) => {
    const urlObj = new URL(req.url ?? '/ws/live-translate', 'http://localhost');
    const targetLang = urlObj.searchParams.get('targetLang') || 'en';
    const voiceName = urlObj.searchParams.get('voice') || '';

    let session: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    try {
      const liveConfig: {
        responseModalities: Modality[];
        inputAudioTranscription: Record<string, never>;
        outputAudioTranscription: Record<string, never>;
        translationConfig: {
          targetLanguageCode: string;
          echoTargetLanguage: boolean;
        };
        speechConfig?: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: string } };
        };
      } = {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        translationConfig: {
          targetLanguageCode: targetLang,
          echoTargetLanguage: false,
        },
      };

      if (voiceName) {
        liveConfig.speechConfig = {
          voiceConfig: { prebuiltVoiceConfig: { voiceName } },
        };
      }

      session = await liveAi.live.connect({
        model: 'gemini-4-live-translate',
        config: liveConfig,
        callbacks: {
          onopen: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, targetLang }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (clientWs.readyState !== clientWs.OPEN) return;
            const content = message.serverContent;
            if (content?.inputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ inputTranscript: content.inputTranscription.text })
              );
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(
                JSON.stringify({ outputTranscript: content.outputTranscription.text })
              );
            }
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
              }
            }
            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ interrupted: true }));
            }
          },
          onerror: (err: unknown) => {
            console.error('Live translate session error:', err);
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.send(
                JSON.stringify({
                  error: 'Live translation session encountered an error.',
                })
              );
            }
          },
          onclose: () => {
            if (clientWs.readyState === clientWs.OPEN) {
              clientWs.close();
            }
          },
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start live translation.';
      console.error('Failed to connect to gemini-4-live-translate:', err);
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify({ error: msg }));
        clientWs.close();
      }
      return;
    }

    clientWs.on('message', (data) => {
      if (!session) return;
      try {
        const parsed = JSON.parse(data.toString()) as { audio?: string };
        if (parsed.audio) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // ignore malformed frames
      }
    });

    clientWs.on('close', () => {
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Disable Vite HMR socket in middleware mode so @vite/client never opens an unproxied WebSocket
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Verdant Studio running on http://localhost:${PORT}`);
  });
}

startServer();
