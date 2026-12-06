import 'dotenv/config';
import express from 'express';
import http from 'http';
import jwt from 'jsonwebtoken';
import path from 'path';
import { Server as SocketIOServer } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import { db, initializeDatabase } from './server/db/database';
import { JWT_SECRET } from './server/middleware/auth';
import { authRouter } from './server/routes/auth';
import { clinicalRouter } from './server/routes/clinical';
import { ehrRouter } from './server/routes/ehr';
import { governanceRouter } from './server/routes/governance';
import { hospitalsRouter } from './server/routes/hospitals';

async function startServer() {
  initializeDatabase();

  const app = express();
  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: { origin: '*' },
    path: '/socket.io',
  });

  app.locals.io = io;

  // Socket.IO JWT & conversation membership enforcement
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      next(new Error('Authentication required'));
      return;
    }
    try {
      const decoded = jwt.verify(String(token), JWT_SECRET) as { userId: number; role: string; tokenId: string };
      const session = db.prepare('SELECT revoked FROM user_sessions WHERE token_id = ?').get(decoded.tokenId) as
        | { revoked: number }
        | undefined;
      if (!session || session.revoked === 1) {
        next(new Error('Session expired'));
        return;
      }
      socket.data.userId = decoded.userId;
      socket.data.role = decoded.role;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    const uid = socket.data.userId as number;
    socket.join(`user:${uid}`);

    socket.on('chat:join', (conversationId: number) => {
      const member = db
        .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
        .get(Number(conversationId), uid);
      if (member) {
        socket.join(`conv:${conversationId}`);
      } else {
        socket.emit('chat:error', { error: 'Unauthorized conversation join attempt blocked' });
      }
    });

    socket.on('chat:leave', (conversationId: number) => {
      socket.leave(`conv:${conversationId}`);
    });
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'MedVault', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRouter);
  app.use('/api', hospitalsRouter);
  app.use('/api', ehrRouter);
  app.use('/api', clinicalRouter);
  app.use('/api', governanceRouter);

  // Error handler for multer / unexpected API errors
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api')) {
      res.status(err.status || 400).json({ error: err.message || 'Request error' });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = Number(process.env.PORT || 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`MedVault server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MedVault server:', err);
  process.exit(1);
});
