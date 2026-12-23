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

  // Enforce explicit 2 MB JSON/urlencoded body limit (supports pasted chats while capping abuse)
  app.useBodyParser('json', { limit: '2mb' });
  app.useBodyParser('urlencoded', { extended: true, limit: '2mb' });

  const allowedOrigins = getAllowedOrigins();
  app.enableCors({
    origin: (origin, callback) => {
      // Allow non-browser clients (health checks, curl) with no Origin header
      if (!origin) return callback(null, true);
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

  await app.listen(process.env.PORT ?? 4000);
}
await bootstrap();
