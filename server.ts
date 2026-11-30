import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import express from 'express';
import type { Request, Response } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import JSZip from 'jszip';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import type { Content, GenerateContentResponse, LiveServerMessage } from '@google/genai';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

type ChatMessageInput = {
  role: 'user' | 'model';
  text: string;
};

type NowPlayingContext = {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
};

type ChatRequestBody = {
  messages?: ChatMessageInput[];
  mode?: 'fast' | 'balanced' | 'deep';
  systemInstruction?: string;
  nowPlaying?: NowPlayingContext | null;
};

const VALID_VOICES = new Set(['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir']);

function getGenAIClient(apiVersion?: string): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      ...(apiVersion ? { apiVersion } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractErrorMessage(err: unknown): string {
  let candidate = '';
  if (err instanceof Error) {
    candidate = err.message;
  } else if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const nestedErr = rec.error as Record<string, unknown> | undefined;
    if (typeof rec.message === 'string' && rec.message) {
      candidate = rec.message;
    } else if (nestedErr && typeof nestedErr.message === 'string' && nestedErr.message) {
      candidate = nestedErr.message;
    } else if (typeof rec.reason === 'string' && rec.reason) {
      candidate = rec.reason;
    } else {
      try {
        candidate = JSON.stringify(err);
      } catch {
        candidate = String(err);
      }
    }
  } else {
    candidate = String(err);
  }

  // Unwrap serialized Google API JSON payloads inside Error.message
  let trimmed = candidate.trim();
  for (let i = 0; i < 2; i++) {
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as { error?: { message?: string }; message?: string };
        const inner = parsed.error?.message || parsed.message;
        if (typeof inner === 'string' && inner.trim()) {
          trimmed = inner.trim();
          continue;
        }
      } catch {
        break;
      }
    }
    break;
  }
  return trimmed;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = extractErrorMessage(err);
  if (
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('403') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('API key')
  ) {
    return {
      status: 403,
      message: 'API key missing or rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit or quota reached for this Gemini model. Wait briefly or switch to Fast (3.1 Flash Lite).',
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.includes('high demand')) {
    return {
      status: 503,
      message: 'The selected Gemini model is temporarily experiencing high demand. Please retry or switch to Fast (3.1 Flash Lite).',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return {
      status: 404,
      message: `Requested Gemini endpoint or model unavailable: ${raw}`,
    };
  }
  return {
    status: 500,
    message: raw || 'Unexpected server error communicating with Gemini.',
  };
}

function buildSystemInstruction(basePersona: string, nowPlaying?: NowPlayingContext | null): string {
  const parts: string[] = [
    basePersona.trim() ||
      'You are Prime One Companion, a concise, knowledgeable music curator, audio engineer, and ID3 tag assistant built into the Prime One Android music player.',
  ];
  if (nowPlaying?.title) {
    parts.push(
      `Listener context — currently active track in Prime One: "${nowPlaying.title}" by ${nowPlaying.artist || 'Unknown Artist'}${
        nowPlaying.album ? ` (Album: ${nowPlaying.album})` : ''
      }${nowPlaying.genre ? `, Genre: ${nowPlaying.genre}` : ''}.`
    );
  }
  return parts.join('\n\n');
}

function resolvePublicAppOrigin(req: Request): { currentOrigin: string; sharedOrigin: string } {
  const xfProtoRaw = req.headers['x-forwarded-proto'];
  const proto =
    (typeof xfProtoRaw === 'string' ? xfProtoRaw.split(',')[0].trim() : req.protocol) || 'https';
  const xfHostRaw = req.headers['x-forwarded-host'];
  const host =
    (typeof xfHostRaw === 'string' ? xfHostRaw.split(',')[0].trim() : req.get('host')) || '';

  const currentOrigin = host ? `${proto}://${host}` : '';
  const configuredShared = (
    process.env.SHARED_APP_URL ||
    process.env.APP_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');

  if (configuredShared) {
    return { currentOrigin: currentOrigin || configuredShared, sharedOrigin: configuredShared };
  }

  // Convert ephemeral Cloud Run AI Studio dev host -> Shared App URL when present
  const sharedOrigin = currentOrigin
    ? currentOrigin.replace('://ais-dev-', '://ais-pre-')
    : '';
  return { currentOrigin, sharedOrigin };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Allow linked standalone HTML (file:// Origin: null) and Capacitor APKs to reach backend voice & AI APIs
  app.use('/api', (req, res, next) => {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '*';
    res.setHeader('Access-Control-Allow-Origin', reqOrigin === 'null' ? '*' : reqOrigin || '*');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/gemini/status', (_req: Request, res: Response) => {
    res.json({
      configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      models: {
        fast: 'gemini-3.1-flash-lite',
        balanced: 'gemini-3.8-flash',
        deep: 'gemini-3.8-flash',
        live: 'gemini-3.8-live',
        tts: 'gemini-3.8-flash-lite-tts',
      },
      paidModelEnabled: false,
    });
  });

  app.post('/api/gemini/chat', async (req: Request, res: Response) => {
    const ai = getGenAIClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Configure it in AI Studio Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as ChatRequestBody;
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const cleaned = rawMessages
      .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
      .map((m) => ({
        role: (m.role === 'model' ? 'model' : 'user') as 'user' | 'model',
        text: m.text.trim(),
      }));

    if (cleaned.length === 0) {
      res.status(400).json({ error: 'At least one message is required.' });
      return;
    }

    const latest = cleaned[cleaned.length - 1];
    const priorHistory: Content[] = cleaned.slice(0, -1).map((m) => ({
      role: m.role,
      parts: [{ text: m.text }],
    }));

    const mode = body.mode || 'balanced';
    const model =
      mode === 'fast' ? 'gemini-3.1-flash-lite' : 'gemini-3.8-flash';
    const thinkingLevel =
      mode === 'fast'
        ? ThinkingLevel.MINIMAL
        : mode === 'deep'
        ? ThinkingLevel.HIGH
        : ThinkingLevel.MEDIUM;

    const systemInstruction = buildSystemInstruction(
      typeof body.systemInstruction === 'string' ? body.systemInstruction : '',
      body.nowPlaying
    );

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeRaw = (chunk: string) => {
      if (!res.writableEnded) {
        res.write(chunk);
      }
    };
    const writeEvent = (payload: Record<string, unknown>) => {
      writeRaw(`data: ${JSON.stringify(payload)}\n\n`);
    };

    // Emit initial SSE comment immediately so reverse proxies / clients receive first bytes
    writeRaw(': open\n\n');

    let clientClosed = false;
    const reqController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        reqController.abort(new Error('Client disconnected'));
      }
    });

    const keepaliveTimer = setInterval(() => {
      writeRaw(': keepalive\n\n');
    }, 2500);

    const tStart = Date.now();
    console.log(`[gemini/chat] start mode=${mode} model=${model} thinking=${thinkingLevel}`);

    try {
      const runAttempt = async (
        targetModel: string,
        targetThinking: ThinkingLevel,
        firstByteTimeoutMs: number
      ) => {
        const attemptController = new AbortController();
        const onParentAbort = () => attemptController.abort(reqController.signal.reason);
        reqController.signal.addEventListener('abort', onParentAbort, { once: true });

        let gotAnyChunk = false;
        let lastThinkingEmit = 0;
        const firstByteTimer = setTimeout(() => {
          if (!gotAnyChunk) {
            attemptController.abort(
              new Error(`Upstream timeout after ${firstByteTimeoutMs}ms waiting for ${targetModel}`)
            );
          }
        }, firstByteTimeoutMs);

        try {
          const chat = ai.chats.create({
            model: targetModel,
            history: priorHistory,
            config: {
              systemInstruction,
              abortSignal: attemptController.signal,
              thinkingConfig: {
                thinkingLevel: targetThinking,
              },
            },
          });

          const streamResponse = await chat.sendMessageStream({
            message: latest.text,
            config: {
              abortSignal: attemptController.signal,
            },
          });

          console.log(
            `[gemini/chat] stream opened model=${targetModel} in ${Date.now() - tStart}ms`
          );

          for await (const chunk of streamResponse) {
            if (!gotAnyChunk) {
              gotAnyChunk = true;
              clearTimeout(firstByteTimer);
              console.log(
                `[gemini/chat] first chunk model=${targetModel} in ${Date.now() - tStart}ms`
              );
            }
            if (clientClosed) break;

            const c = chunk as GenerateContentResponse;
            const parts = c.candidates?.[0]?.content?.parts as
              | Array<{ thought?: boolean; text?: string }>
              | undefined;
            const hasThought = Boolean(parts?.some((p) => p?.thought));

            if (hasThought && !c.text) {
              const now = Date.now();
              if (now - lastThinkingEmit > 800) {
                lastThinkingEmit = now;
                writeEvent({ thinking: true, model: targetModel });
              }
            }

            if (c.text) {
              writeEvent({ delta: c.text });
            }
          }
        } finally {
          clearTimeout(firstByteTimer);
          reqController.signal.removeEventListener('abort', onParentAbort);
        }
      };

      let activeModel = model;
      const firstByteBudgetMs =
        mode === 'deep' ? 22000 : mode === 'balanced' ? 14000 : 12000;

      try {
        await runAttempt(model, thinkingLevel, firstByteBudgetMs);
      } catch (firstErr) {
        if (clientClosed) return;
        const { status, message } = formatGeminiError(firstErr);
        const isTimeout = message.toLowerCase().includes('timeout') || (firstErr as Error)?.name === 'AbortError';
        console.warn(
          `[gemini/chat] primary attempt failed model=${model} status=${status} msg="${message}" (${Date.now() - tStart}ms)`
        );

        if ((status === 503 || isTimeout) && mode === 'balanced' && model === 'gemini-3.8-flash') {
          activeModel = 'gemini-3.1-flash-lite';
          writeEvent({ status: 'fallback', model: activeModel });
          await runAttempt('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL, 12000);
        } else {
          throw firstErr;
        }
      }

      if (!clientClosed) {
        writeEvent({ done: true, model: activeModel });
        res.end();
      }
      console.log(`[gemini/chat] complete model=${activeModel} total=${Date.now() - tStart}ms`);
    } catch (err) {
      if (!clientClosed) {
        const rawMsg = extractErrorMessage(err);
        const isTimeout =
          rawMsg.toLowerCase().includes('timeout') || (err as Error)?.name === 'AbortError';
        const formatted = isTimeout
          ? 'The selected Gemini model timed out under heavy load. Please retry or switch to Fast (3.1 Flash Lite).'
          : formatGeminiError(err).message;
        console.error(`[gemini/chat] error (${Date.now() - tStart}ms):`, rawMsg);
        writeEvent({ error: formatted });
        res.end();
      }
    } finally {
      clearInterval(keepaliveTimer);
    }
  });

  const EXCLUDED_DIRS = new Set([
    'node_modules',
    '.git',
    '.aistudio',
    '.vscode',
    'tmp',
    'dist',
    'dev-dist',
    'android',
    'build',
    'coverage',
    '.cache',
    '.local',
    '.idea',
  ]);

  const SHARED_EXCLUDED_FILES = new Set([
    'firestore.rules',
    'eslint.config.js',
    'firestore.rules.test.ts',
    'security_spec.md',
    'firebase-blueprint.json',
    'metadata.json',
    '.env.example',
    'public/app-cover.png',
    'public/apple-touch-icon.png',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
  ]);

  function shouldExcludePrefix(relPosixPath: string, target: 'windows' | 'android'): boolean {
    const prefixes =
      target === 'android'
        ? ['public/assets', 'electron', 'release']
        : ['public/assets', 'android-config', 'release'];
    return prefixes.some((prefix) => relPosixPath === prefix || relPosixPath.startsWith(`${prefix}/`));
  }

  function shouldIncludeZipFile(relPosixPath: string, target: 'windows' | 'android'): boolean {
    if (!relPosixPath) return false;
    if (shouldExcludePrefix(relPosixPath, target)) return false;
    if (SHARED_EXCLUDED_FILES.has(relPosixPath)) return false;

    if (target === 'windows') {
      if (
        relPosixPath === '.github/workflows/build-android-apk.yml' ||
        relPosixPath === 'capacitor.config.json' ||
        relPosixPath === 'public/android-app-icon.png' ||
        relPosixPath === 'public/android-app-cover.png'
      ) {
        return false;
      }
    } else {
      if (
        relPosixPath === '.github/workflows/build-windows-app.yml' ||
        relPosixPath === 'public/windows-app-icon.png'
      ) {
        return false;
      }
    }

    const baseName = path.posix.basename(relPosixPath);
    if (
      baseName === '.DS_Store' ||
      baseName === 'bun.lock' ||
      baseName.endsWith('.zip') ||
      baseName.endsWith('.log')
    ) {
      return false;
    }

    if (
      (target === 'windows' && relPosixPath === 'public/windows-app-icon.png') ||
      (target === 'android' &&
        (relPosixPath === 'public/android-app-icon.png' ||
          relPosixPath === 'public/android-app-cover.png'))
    ) {
      return true;
    }

    if (relPosixPath.startsWith('public/') && /\.(png|jpe?g|webp|gif|bmp)$/i.test(baseName)) {
      return false;
    }
    if (baseName.startsWith('.env') && baseName !== '.env.example') {
      return false;
    }
    return true;
  }

  function addDirectoryToZip(
    zip: JSZip,
    rootDir: string,
    currentDir: string,
    target: 'windows' | 'android'
  ) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = path.relative(rootDir, fullPath).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        if (shouldExcludePrefix(relPosix, target)) continue;
        addDirectoryToZip(zip, rootDir, fullPath, target);
      } else if (entry.isFile()) {
        if (!shouldIncludeZipFile(relPosix, target)) continue;
        const data = fs.readFileSync(fullPath);
        zip.file(relPosix, data, {
          createFolders: false,
          unixPermissions: relPosix.endsWith('.sh') ? 0o755 : 0o644,
        });
      }
    }
  }

  function streamGitHubZip(res: Response, target: 'windows' | 'android', filename: string) {
    try {
      const projectRoot = process.cwd();
      const zip = new JSZip();
      addDirectoryToZip(zip, projectRoot, projectRoot, target);

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');

      zip
        .generateNodeStream({
          type: 'nodebuffer',
          streamFiles: true,
          platform: 'UNIX',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        })
        .on('error', (streamErr) => {
          console.error(`[export/${target}-zip] stream error:`, streamErr);
          if (!res.headersSent) {
            res.status(500).json({ error: 'Failed to generate GitHub ZIP stream.' });
          } else {
            res.end();
          }
        })
        .pipe(res);
    } catch (err) {
      console.error(`[export/${target}-zip] error:`, err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to package repository ZIP.',
      });
    }
  }

  app.get('/api/export/github-zip', (_req: Request, res: Response) => {
    streamGitHubZip(res, 'windows', 'Prime-One-GitHub-App.zip');
  });

  app.get('/api/export/android-github-zip', (_req: Request, res: Response) => {
    streamGitHubZip(res, 'android', 'Prime-One-Android-GitHub.zip');
  });

  app.get('/api/export/workflow', (_req: Request, res: Response) => {
    try {
      const workflowPath = path.join(process.cwd(), '.github', 'workflows', 'build-android-apk.yml');
      if (!fs.existsSync(workflowPath)) {
        res.status(404).json({ error: 'GitHub Actions workflow file not found.' });
        return;
      }
      const yaml = fs.readFileSync(workflowPath, 'utf8');
      res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="build-android-apk.yml"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(yaml);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to read workflow file.',
      });
    }
  });

  app.get('/api/export/windows-workflow', (_req: Request, res: Response) => {
    try {
      const workflowPath = path.join(process.cwd(), '.github', 'workflows', 'build-windows-app.yml');
      if (!fs.existsSync(workflowPath)) {
        res.status(404).json({ error: 'Windows 11 GitHub Actions workflow file not found.' });
        return;
      }
      const yaml = fs.readFileSync(workflowPath, 'utf8');
      res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="build-windows-app.yml"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(yaml);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to read Windows 11 workflow file.',
      });
    }
  });

  app.get('/api/export/linked-html', (req: Request, res: Response) => {
    try {
      const { currentOrigin, sharedOrigin } = resolvePublicAppOrigin(req);
      const targetUrl = sharedOrigin || currentOrigin || 'https://localhost:3000';
      const fallbackUrl = currentOrigin || targetUrl;
      const publicDir = path.join(process.cwd(), 'public');

      const readDataUrl = (filename: string, mime: string): string => {
        const fp = path.join(publicDir, filename);
        if (!fs.existsSync(fp)) return '';
        return `data:${mime};base64,${fs.readFileSync(fp).toString('base64')}`;
      };

      const iconDataUrl =
        readDataUrl('windows-app-icon.png', 'image/png') ||
        readDataUrl('icon.svg', 'image/svg+xml');
      const coverDataUrl = iconDataUrl;

      const safeTargetJson = JSON.stringify(targetUrl).replace(/</g, '\\u003c');
      const safeFallbackJson = JSON.stringify(fallbackUrl).replace(/</g, '\\u003c');

      const linkedHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <meta name="theme-color" content="#090d16" />
  <title>Prime One — Linked Player</title>
  ${iconDataUrl ? `<link rel="icon" type="image/png" href="${iconDataUrl}" />` : ''}
  ${iconDataUrl ? `<link rel="apple-touch-icon" href="${iconDataUrl}" />` : ''}
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at 50% 0%, #172542 0%, #090d16 62%, #04060b 100%);
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: rgba(13, 20, 36, 0.88);
      border: 1px solid rgba(56, 189, 248, 0.28);
      border-radius: 28px;
      padding: 24px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(18px);
    }
    .cover-wrap {
      display: flex;
      align-items: center;
      gap: 16px;
      margin-bottom: 18px;
    }
    .cover {
      width: 76px;
      height: 94px;
      border-radius: 18px;
      object-fit: cover;
      border: 2px solid rgba(34, 211, 238, 0.45);
      box-shadow: 0 10px 28px rgba(6, 182, 212, 0.25);
      flex-shrink: 0;
      background: #090d16;
    }
    h1 { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
    .sub { font-size: 12px; color: #94a3b8; margin-top: 4px; line-height: 1.45; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      background: rgba(34, 211, 238, 0.14);
      color: #67e8f9;
      border: 1px solid rgba(34, 211, 238, 0.3);
    }
    .dot {
      width: 7px; height: 7px; border-radius: 50%;
      background: #fbbf24;
    }
    .dot.ok { background: #34d399; }
    .dot.err { background: #f87171; }
    .btn-primary {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 48px;
      border: 0;
      border-radius: 16px;
      background: linear-gradient(135deg, #22d3ee, #3b82f6);
      color: #030712;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
      text-decoration: none;
      margin-top: 14px;
      box-shadow: 0 12px 30px rgba(6, 182, 212, 0.3);
    }
    .btn-secondary {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 42px;
      border-radius: 14px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: #e2e8f0;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      text-decoration: none;
      margin-top: 10px;
    }
    .field { margin-top: 16px; }
    .label { font-size: 11px; color: #94a3b8; font-weight: 600; margin-bottom: 6px; display: block; }
    input[type="url"] {
      width: 100%;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(0, 0, 0, 0.45);
      color: #f8fafc;
      font-size: 12px;
      outline: none;
    }
    input[type="url"]:focus { border-color: #22d3ee; }
    .note {
      margin-top: 14px;
      padding: 12px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.09);
      font-size: 11px;
      color: #cbd5e1;
      line-height: 1.5;
    }
    .row { display: flex; gap: 8px; margin-top: 8px; }
    .row > button { flex: 1; margin-top: 0; }
    label.check {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 12px;
      font-size: 12px;
      color: #cbd5e1;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="cover-wrap">
      ${coverDataUrl ? `<img class="cover" src="${coverDataUrl}" alt="Prime One Emblem" title="Prime One" />` : ''}
      <div>
        <h1>Prime One</h1>
        <p class="sub">Linked HTML launcher on your device — opens directly through your live server with natural AI voices (Zephyr, Puck, Charon, Kore, Fenrir).</p>
        <div class="badge"><span id="dot" class="dot"></span><span id="statusText">Checking server link...</span></div>
      </div>
    </div>

    <a id="openBtn" class="btn-primary" href="${targetUrl}">Open Linked Prime One Player</a>
    <a id="devBtn" class="btn-secondary" href="${fallbackUrl}">Open Preview Server URL</a>

    <label class="check">
      <input id="autoOpen" type="checkbox" />
      <span>Auto-open live player immediately when opening this file</span>
    </label>

    <div class="field">
      <label class="label" for="serverInput">Linked Server URL (your Shared or Cloud Run link)</label>
      <input id="serverInput" type="url" value="" placeholder="https://..." />
      <div class="row">
        <button id="saveBtn" type="button" class="btn-secondary">Save Linked URL</button>
        <button id="resetBtn" type="button" class="btn-secondary">Reset Default</button>
      </div>
    </div>

    <div class="note">
      <strong>Tip:</strong> For permanent mobile access outside AI Studio chat, publish your app via <strong>Share / Deploy</strong> in AI Studio once so the Shared URL stays awake 24/7, or install via Chrome / Safari <strong>Add to Home Screen</strong>.
    </div>
  </main>

  <script>
    (function () {
      var DEFAULT_URL = ${safeTargetJson};
      var FALLBACK_URL = ${safeFallbackJson};
      var STORAGE_KEY = 'prime_one_linked_launcher_url';
      var AUTO_KEY = 'prime_one_linked_auto_open';

      var input = document.getElementById('serverInput');
      var openBtn = document.getElementById('openBtn');
      var devBtn = document.getElementById('devBtn');
      var dot = document.getElementById('dot');
      var statusText = document.getElementById('statusText');
      var autoCheck = document.getElementById('autoOpen');

      function normalize(v) {
        try {
          var u = new URL((v || '').trim());
          if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
        } catch (e) {}
        return DEFAULT_URL;
      }

      var currentUrl = normalize(localStorage.getItem(STORAGE_KEY) || DEFAULT_URL);
      input.value = currentUrl;
      openBtn.href = currentUrl;
      if (FALLBACK_URL === currentUrl) devBtn.style.display = 'none';

      var autoEnabled = localStorage.getItem(AUTO_KEY) === '1';
      autoCheck.checked = autoEnabled;
      autoCheck.addEventListener('change', function () {
        localStorage.setItem(AUTO_KEY, autoCheck.checked ? '1' : '0');
      });

      function checkStatus(url) {
        dot.className = 'dot';
        statusText.textContent = 'Checking live link...';
        fetch(url + '/api/gemini/status', { mode: 'cors' })
          .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
          .then(function () {
            dot.className = 'dot ok';
            statusText.textContent = 'Server Online · Natural Voices Ready';
          })
          .catch(function () {
            dot.className = 'dot';
            statusText.textContent = 'Tap Open Player (Sign in if private preview)';
          });
      }

      document.getElementById('saveBtn').addEventListener('click', function () {
        currentUrl = normalize(input.value);
        input.value = currentUrl;
        localStorage.setItem(STORAGE_KEY, currentUrl);
        openBtn.href = currentUrl;
        checkStatus(currentUrl);
      });

      document.getElementById('resetBtn').addEventListener('click', function () {
        localStorage.removeItem(STORAGE_KEY);
        currentUrl = DEFAULT_URL;
        input.value = currentUrl;
        openBtn.href = currentUrl;
        checkStatus(currentUrl);
      });

      checkStatus(currentUrl);
      if (autoEnabled) {
        setTimeout(function () {
          window.location.href = currentUrl;
        }, 450);
      }
    })();
  </script>
</body>
</html>`;

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="Prime-One-Linked.html"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(linkedHtml);
    } catch (err) {
      console.error('[export/linked-html] error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to export linked HTML.',
      });
    }
  });

  app.get('/api/export/html', async (req: Request, res: Response) => {
    try {
      const projectRoot = process.cwd();
      const distDir = path.join(projectRoot, 'dist');
      const distHtmlPath = path.join(distDir, 'index.html');
      const { currentOrigin, sharedOrigin } = resolvePublicAppOrigin(req);

      if (!fs.existsSync(distHtmlPath)) {
        const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
        await execFileAsync(npxCmd, ['vite', 'build'], { cwd: projectRoot });
      }

      if (!fs.existsSync(distHtmlPath)) {
        res.status(500).json({ error: 'Production bundle not available to package HTML.' });
        return;
      }

      let html = fs.readFileSync(distHtmlPath, 'utf8');

      // Inline stylesheets
      html = html.replace(
        /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi,
        (_match, href: string) => {
          const clean = href.replace(/^\//, '');
          const cssPath = path.join(distDir, clean);
          if (fs.existsSync(cssPath)) {
            const css = fs.readFileSync(cssPath, 'utf8');
            return `<style>${css}</style>`;
          }
          return '';
        }
      );

      // Build map of static asset files in dist/ (and public/) to data URLs
      const assetDataUrls = new Map<string, string>();
      const mimeByExt: Record<string, string> = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon',
      };

      const distAssetsDir = path.join(distDir, 'assets');
      if (fs.existsSync(distAssetsDir)) {
        for (const name of fs.readdirSync(distAssetsDir)) {
          const ext = path.extname(name).toLowerCase();
          const mime = mimeByExt[ext];
          if (mime) {
            const b64 = fs.readFileSync(path.join(distAssetsDir, name)).toString('base64');
            assetDataUrls.set(`/assets/${name}`, `data:${mime};base64,${b64}`);
          }
        }
      }

      const publicDir = path.join(projectRoot, 'public');
      for (const pubFile of ['windows-app-icon.png', 'icon.svg']) {
        const fp = path.join(publicDir, pubFile);
        const ext = path.extname(pubFile).toLowerCase();
        if (fs.existsSync(fp) && mimeByExt[ext]) {
          const b64 = fs.readFileSync(fp).toString('base64');
          const dataUri = `data:${mimeByExt[ext]};base64,${b64}`;
          assetDataUrls.set(`/${pubFile}`, dataUri);
          assetDataUrls.set(`./${pubFile}`, dataUri);
        }
      }

      // Inline icons & strip manifest / service worker registration for single-file portability
      html = html.replace(/<link\b[^>]*rel=["']manifest["'][^>]*>/gi, '');
      html = html.replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*>/gi, '');
      html = html.replace(/<script\b[^>]*src=["'][^"']*registerSW\.js["'][^>]*>\s*<\/script>/gi, '');
      html = html.replace(
        /<link\b([^>]*href=["'](\.?\/[^"']+\.(?:svg|png|ico))["'][^>]*)>/gi,
        (full, attrs: string, href: string) => {
          const dataUrl = assetDataUrls.get(href);
          if (!dataUrl) return full;
          return `<link${attrs.replace(href, dataUrl)}>`;
        }
      );

      // Inject linked server origin before inline app bundle executes so file:// HTML links back to natural AI voices when online
      const apiBase = sharedOrigin || currentOrigin;
      if (apiBase) {
        const linkScript = `<script>window.__PRIME_ONE_API_BASE__=${JSON.stringify(apiBase).replace(/</g, '\\u003c')};window.__PRIME_ONE_SHARED_URL__=${JSON.stringify(sharedOrigin || apiBase).replace(/</g, '\\u003c')};</script>`;
        html = html.replace('</head>', `${linkScript}\n</head>`);
      }

      // Inline compiled JS bundle(s) with embedded image data URLs (quotes and template literals)
      html = html.replace(
        /<script\b([^>]*?)src=["']([^"']+\.js)["']([^>]*)>\s*<\/script>/gi,
        (full, pre: string, src: string, post: string) => {
          const clean = src.replace(/^\//, '');
          const jsPath = path.join(distDir, clean);
          if (!fs.existsSync(jsPath)) return full;
          let js = fs.readFileSync(jsPath, 'utf8');
          for (const [assetPath, dataUrl] of assetDataUrls.entries()) {
            js = js
              .split(`"${assetPath}"`)
              .join(`"${dataUrl}"`)
              .split(`'${assetPath}'`)
              .join(`'${dataUrl}'`)
              .split(`\`${assetPath}\``)
              .join(`"${dataUrl}"`);
          }
          // Escape closing script tag literals safely inside JS strings/templates
          js = js.replace(/<\/script/gi, '<\\/script');
          const attrs = `${pre} ${post}`.replace(/\bcrossorigin\b/gi, '').trim();
          return `<script ${attrs}>${js}</script>`;
        }
      );

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="Prime-One-Player.html"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(html);
    } catch (err) {
      console.error('[export/html] error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to export standalone HTML.',
      });
    }
  });

  function wrapPcm24kToWav(pcmBuffer: Buffer): Buffer {
    const header = Buffer.alloc(44);
    const dataLen = pcmBuffer.length;
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + dataLen, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16); // PCM chunk size
    header.writeUInt16LE(1, 20); // AudioFormat: 1 (PCM)
    header.writeUInt16LE(1, 22); // NumChannels: 1 (Mono)
    header.writeUInt32LE(24000, 24); // SampleRate: 24000 Hz
    header.writeUInt32LE(24000 * 2, 28); // ByteRate
    header.writeUInt16LE(2, 32); // BlockAlign
    header.writeUInt16LE(16, 34); // BitsPerSample
    header.write('data', 36);
    header.writeUInt32LE(dataLen, 40);
    return Buffer.concat([header, pcmBuffer]);
  }

  async function synthesizeViaLive(
    textToRead: string,
    voiceName: string,
    styleHint: string
  ): Promise<string> {
    const versions: Array<'v1beta' | 'v1alpha'> = ['v1beta', 'v1alpha'];
    let lastErr: unknown = new Error('Live voice session unavailable.');

    for (const ver of versions) {
      const client = getGenAIClient(ver);
      if (!client) continue;
      try {
        const wavBase64 = await new Promise<string>((resolve, reject) => {
          const chunks: Buffer[] = [];
          let settled = false;
          let sessionRef: Awaited<ReturnType<typeof client.live.connect>> | null = null;

          const finish = (err?: unknown) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            try {
              sessionRef?.close();
            } catch {
              // ignore close errors
            }
            if (err) {
              reject(err);
              return;
            }
            if (chunks.length === 0) {
              reject(new Error('No audio generated by Live voice model.'));
              return;
            }
            const wavBuf = wrapPcm24kToWav(Buffer.concat(chunks));
            resolve(wavBuf.toString('base64'));
          };

          const timeout = setTimeout(() => {
            if (chunks.length > 0) {
              finish();
            } else {
              finish(new Error('Natural voice synthesis timed out.'));
            }
          }, 28000);

          client.live
            .connect({
              model: 'gemini-3.8-live',
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
                systemInstruction: `You are a voice narrator (${styleHint}). Read the user's provided text aloud verbatim, clearly and naturally, without adding any commentary, intros, or outros.`,
              },
              callbacks: {
                onmessage: (message: LiveServerMessage) => {
                  const content = message.serverContent;
                  for (const part of content?.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      chunks.push(Buffer.from(part.inlineData.data, 'base64'));
                    }
                  }
                  if (content?.turnComplete) {
                    finish();
                  }
                },
                onerror: (err: unknown) => {
                  finish(err);
                },
                onclose: () => {
                  if (!settled) {
                    if (chunks.length > 0) finish();
                    else finish(new Error('Voice stream closed early.'));
                  }
                },
              },
            })
            .then((session) => {
              sessionRef = session;
              if (settled) {
                try {
                  session.close();
                } catch {
                  // ignore
                }
                return;
              }
              session.sendRealtimeInput({
                text: `Read the following text aloud naturally verbatim:\n\n${textToRead}`,
              });
            })
            .catch((err) => finish(err));
        });

        return wavBase64;
      } catch (err) {
        lastErr = err;
      }
    }

    throw lastErr;
  }

  app.post('/api/gemini/read-aloud', async (req: Request, res: Response) => {
    const ai = getGenAIClient('v1beta');
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as {
      text?: string;
      voice?: string;
      style?: string;
    };
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Please provide text or an HTML file to read aloud.' });
      return;
    }

    const clippedText = rawText.slice(0, 3500);
    const voiceName = VALID_VOICES.has(body.voice || '') ? (body.voice as string) : 'Zephyr';
    const styleHint =
      typeof body.style === 'string' && body.style.trim()
        ? body.style.trim().slice(0, 120)
        : 'Warm, natural, expressive human narrator';

    try {
      let base64Audio = '';
      let modelUsed = 'gemini-3.8-flash-lite-tts';

      // 1. Try specialized TTS endpoint first (v1alpha / v1beta)
      for (const ver of ['v1alpha', 'v1beta'] as const) {
        const ttsClient = getGenAIClient(ver);
        if (!ttsClient) continue;
        try {
          const response = await ttsClient.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [{ text: `${styleHint}: ${clippedText}` }],
              },
            ],
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName },
                },
              },
            },
          });
          const data = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (data) {
            base64Audio = data;
            break;
          }
        } catch {
          // try next version or fall through to Live synthesizer
        }
      }

      // 2. Seamless Live neural voice fallback if TTS unary schema isn't enabled on this gateway
      if (!base64Audio) {
        modelUsed = 'gemini-3.8-live';
        base64Audio = await synthesizeViaLive(clippedText, voiceName, styleHint);
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        voice: voiceName,
        model: modelUsed,
        truncated: rawText.length > clippedText.length,
      });
    } catch (err) {
      const f = formatGeminiError(err);
      res.status(f.status).json({ error: f.message });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  let viteServerRef: { close: () => Promise<void> } | null = null;

  if (!IS_PRODUCTION) {
    const viteReadyPromise = (async () => {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null,
        },
        appType: 'spa',
      });
      viteServerRef = vite;
      return vite;
    })();

    viteReadyPromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });

    // Prevent Vite dev client from opening failing WebSockets to port 24678 when HMR is disabled
    app.get('/@vite/client', async (_req: Request, res: Response, next) => {
      try {
        const vite = await viteReadyPromise;
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patched = result.code.replace(
          /createConnection:\s*\(\)\s*=>\s*new WebSocket\([^)]*\)/g,
          'createConnection: () => ({ readyState: 1, OPEN: 1, addEventListener() {}, send() {}, close() {} })'
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });

    app.use(async (req, res, next) => {
      try {
        const vite = await viteReadyPromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.on('upgrade', (request, socket, head) => {
    try {
      const parsed = new URL(request.url || '/', 'http://localhost');
      if (parsed.pathname === '/api/gemini/live') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket, req: http.IncomingMessage) => {
    const ai = getGenAIClient('v1beta');
    if (!ai) {
      clientWs.send(
        JSON.stringify({
          error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
        })
      );
      clientWs.close();
      return;
    }

    const reqUrl = new URL(req.url || '/', 'http://localhost');
    const rawVoice = reqUrl.searchParams.get('voice') || 'Zephyr';
    const voiceName = VALID_VOICES.has(rawVoice) ? rawVoice : 'Zephyr';
    const persona = reqUrl.searchParams.get('persona') || '';
    const trackTitle = reqUrl.searchParams.get('trackTitle') || '';
    const trackArtist = reqUrl.searchParams.get('trackArtist') || '';

    const systemInstruction = buildSystemInstruction(
      persona ||
        'You are Prime One Live Voice Companion inside an Android music player. Keep spoken answers crisp, warm, natural, and helpful for music discovery, playlist ideas, sound settings, and lyrics context.',
      trackTitle ? { title: trackTitle, artist: trackArtist } : null
    );

    let closed = false;
    let errorSent = false;

    const sendWsError = (err: unknown) => {
      if (closed || errorSent || clientWs.readyState !== WebSocket.OPEN) return;
      errorSent = true;
      const { message } = formatGeminiError(err);
      clientWs.send(JSON.stringify({ error: message }));
    };

    const connectLiveWithClient = (client: GoogleGenAI) =>
      client.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction,
        },
        callbacks: {
          onopen: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ ready: true, voice: voiceName }));
            }
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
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
            if (content?.turnComplete) {
              clientWs.send(JSON.stringify({ turnComplete: true }));
            }
          },
          onerror: (err: unknown) => {
            const msg = extractErrorMessage(err);
            // Allow v1alpha retry if v1beta returns 404 before failing
            if (msg.includes('404')) return;
            sendWsError(err);
          },
          onclose: (ev: { code?: number; reason?: string } | undefined) => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              if (!errorSent && ev?.code && ev.code !== 1000 && ev.reason) {
                sendWsError(new Error(ev.reason));
              } else if (!errorSent) {
                clientWs.send(JSON.stringify({ closed: true, reason: ev?.reason || '' }));
              }
              if (errorSent) clientWs.close();
            }
          },
        },
      });

    const sessionPromise = connectLiveWithClient(ai)
      .catch(async (err: unknown) => {
        const msg = extractErrorMessage(err);
        if (!closed && msg.includes('404')) {
          const alphaClient = getGenAIClient('v1alpha');
          if (alphaClient) {
            try {
              return await connectLiveWithClient(alphaClient);
            } catch (alphaErr) {
              sendWsError(alphaErr);
              if (!closed && clientWs.readyState === WebSocket.OPEN) clientWs.close();
              return null;
            }
          }
        }
        sendWsError(err);
        if (!closed && clientWs.readyState === WebSocket.OPEN) {
          clientWs.close();
        }
        return null;
      });

    clientWs.on('message', (raw: Buffer | ArrayBuffer | Buffer[]) => {
      if (closed) return;
      try {
        const parsed = JSON.parse(raw.toString()) as {
          audio?: string;
          text?: string;
        };
        sessionPromise.then((session) => {
          if (!session || closed) return;
          if (typeof parsed.audio === 'string' && parsed.audio.length > 0) {
            session.sendRealtimeInput({
              audio: {
                data: parsed.audio,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } else if (typeof parsed.text === 'string' && parsed.text.trim().length > 0) {
            session.sendRealtimeInput({
              text: parsed.text.trim(),
            });
          }
        });
      } catch (e) {
        console.warn('Malformed Live WS frame:', e);
      }
    });

    clientWs.on('close', () => {
      closed = true;
      sessionPromise.then((session) => {
        try {
          session?.close();
        } catch {
          // ignore close errors on teardown
        }
      });
    });

    clientWs.on('error', () => {
      closed = true;
      sessionPromise.then((session) => {
        try {
          session?.close();
        } catch {
          // ignore
        }
      });
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Prime One server running on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    if (viteServerRef) {
      viteServerRef.close().catch(() => {});
    }
    setTimeout(() => process.exit(0), 1500).unref();
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Prime One server:', err);
  process.exit(1);
});
