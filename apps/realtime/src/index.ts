// ─── ALIX Realtime Server ────────────────────────────────────────────────────

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import type { ClientToServerEvents, ServerToClientEvents } from '@alix/shared';
import { registerSessionHandlers } from './handlers/session.js';
import { connectDatabase, lastDbError } from './db.js';
import authRouter from './routes/auth.js';
import quizRouter from './routes/quizzes.js';
import sessionRouter from './routes/sessions.js';
import rosterRouter from './routes/rosters.js';
import aiRouter from './routes/ai.js';
import adminRouter from './routes/admin.js';
import n8nRouter from './routes/n8n.js';
import { alixLoadBalancer } from './services/loadBalancer.js';
import { startModelAutoHealerSchedule } from './services/modelAutoHealer.js';
import {
  getDisposableEmailStats,
  preloadDisposableEmailDatabase,
} from './services/disposableEmail.js';
import {
  isTurnstileEnabled,
  securityHeadersMiddleware,
} from './services/authSecurity.js';

dotenv.config();

preloadDisposableEmailDatabase();

const PORT = Number(process.env.PORT || process.env.ALIX_PORT_REALTIME || 3001);

const app = express();
const httpServer = createServer(app);

// ─── Database ───────────────────────────────────────────────────────────────

connectDatabase();

// ─── CORS & Body Parsers ────────────────────────────────────────────────────

app.use(securityHeadersMiddleware);
app.use(
  cors({
    origin: '*',
    credentials: true,
  }),
);
app.use(express.json({ limit: '20mb' }));
app.use(alixLoadBalancer.expressMiddleware());

// ─── REST API Routes ────────────────────────────────────────────────────────

app.use('/api/auth', authRouter);
app.use('/api/quizzes', quizRouter);
app.use('/api/sessions', sessionRouter);
app.use('/api/rosters', rosterRouter);
app.use('/api/ai', aiRouter);
app.use('/api/admin', adminRouter);
app.use('/api/n8n', n8nRouter);

// Clean JSON 404 handler for all /api/* routes (never emit raw HTML)
app.use('/api', (req, res) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// ─── Socket.IO ──────────────────────────────────────────────────────────────

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

// ─── Health Check ───────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  const isDbConnected = mongoose.connection.readyState === 1;
  const lb = alixLoadBalancer.getTelemetry();
  res.json({
    status: 'ok',
    service: 'alix-realtime',
    nodeId: lb.nodeId,
    loadBalancer: {
      strategy: lb.strategy,
      activeHttpConnections: lb.http.activeConnections,
      totalHttpRequests: lb.http.totalRequests,
      avgHttpLatencyMs: lb.http.avgLatencyMs,
      activeAiRequests: lb.activeAiRequests,
      maxConcurrentAi: lb.maxConcurrentAi,
      aiCacheHits: lb.aiGateway.cacheHits,
      aiFailovers: lb.aiGateway.totalFailovers,
    },
    database: {
      status: isDbConnected ? 'connected' : 'disconnected',
      readyState: mongoose.connection.readyState,
      isConfigured: !!process.env.MONGODB_URI,
      lastError: lastDbError,
    },
    googleAppsScript: {
      isConfigured: !!process.env.GOOGLE_APPSCRIPT_URL,
    },
    disposableEmailProtection: (() => {
      const stats = getDisposableEmailStats();
      return {
        initialized: stats.initialized,
        domainsCount: stats.decodedCount,
        listDate: stats.listDate,
      };
    })(),
    botProtection: {
      turnstileEnabled: isTurnstileEnabled(),
      honeypotEnabled: true,
      bruteForceLockoutEnabled: true,
    },
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
});

app.get('/', (_req, res) => {
  res.json({
    name: 'ALIX Realtime Server',
    version: '0.1.0',
    description: 'ALIX (Active Learning Platform) by RKGlobal EdTech — Realtime Engine',
  });
});

// ─── Socket Connections ─────────────────────────────────────────────────────

io.on('connection', (socket) => {
  console.log(`[ALIX] Client connected: ${socket.id}`);

  registerSessionHandlers(io, socket);

  socket.on('disconnect', (reason) => {
    console.log(`[ALIX] Client disconnected: ${socket.id} (${reason})`);
  });
});

// ─── Start Server ───────────────────────────────────────────────────────────

httpServer.listen(PORT, () => {
  startModelAutoHealerSchedule();
  console.log('');
  console.log('  ╔══════════════════════════════════════════════╗');
  console.log('  ║                                              ║');
  console.log('  ║   🎓  ALIX Realtime Server                  ║');
  console.log('  ║   Active Learning Platform • RKGlobal        ║');
  console.log('  ║                                              ║');
  console.log(`  ║   🚀  Running on port ${PORT}                  ║`);
  console.log('  ║                                              ║');
  console.log('  ╚══════════════════════════════════════════════╝');
  console.log('');
});

export { io, app };
