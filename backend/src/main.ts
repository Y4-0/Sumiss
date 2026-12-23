import './load-env.js';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

function getAllowedOrigins(): string[] {
  const raw = process.env.FRONTEND_URL;
  if (!raw || !raw.trim()) {
    return ['http://localhost:3000'];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });

  // Respect X-Forwarded-For behind Render / reverse proxies so rate limiting uses real client IPs
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.enableShutdownHooks();

  // Baseline HTTP security headers (zero extra dependencies)
  app.use((_req: unknown, res: { setHeader: (k: string, v: string) => void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });

  // Enforce explicit 2 MB JSON/urlencoded body limit (supports pasted chats while capping abuse)
  app.useBodyParser('json', { limit: '2mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '2mb' });

  const allowedOrigins = getAllowedOrigins();
  const allowLoopbackProxy =
    process.env.ALLOW_LOOPBACK_PROXY === 'true' && !process.env.FRONTEND_URL?.trim();

  app.enableCors({
    origin: (origin, callback) => {
      // Allow non-browser clients (health checks, curl) or same-origin proxy calls
      if (!origin || allowLoopbackProxy) return callback(null, true);
      const normalized = origin.replace(/\/+$/, '');
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-session-id'],
    exposedHeaders: ['x-session-id'],
  });

  const host = process.env.HOST || '0.0.0.0';
  await app.listen(process.env.PORT ?? 4000, host);
}
await bootstrap();
