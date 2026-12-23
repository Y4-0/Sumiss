import { execSync, spawn } from 'node:child_process';
import path from 'node:path';

const rootDir = process.cwd();
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');

const frontendPort = String(process.env.PORT || '3000');
const backendPort =
  process.env.BACKEND_PORT || (frontendPort === '4000' ? '4001' : '4000');
const backendInternalUrl = `http://localhost:${backendPort}`;

async function waitForBackend(url, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // Backend still starting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Backend did not become healthy at ${url}/health within ${timeoutMs}ms`);
}

function pushSchema() {
  if (!process.env.DATABASE_URL) {
    console.warn('DATABASE_URL is not set; skipping prisma db push.');
    return;
  }
  console.log('Syncing Prisma schema with PostgreSQL...');
  execSync('npx prisma db push --skip-generate', {
    cwd: backendDir,
    stdio: 'inherit',
    env: process.env,
  });
}

async function main() {
  pushSchema();

  const backend = spawn(process.execPath, ['dist/main.js'], {
    cwd: backendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: process.env.NODE_ENV || 'production',
      PORT: backendPort,
      ALLOW_LOOPBACK_PROXY: 'true',
    },
  });

  let frontend = null;
  let shuttingDown = false;

  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    backend.kill('SIGTERM');
    if (frontend) frontend.kill('SIGTERM');
    setTimeout(() => process.exit(code), 1500).unref();
  };

  process.on('SIGTERM', () => shutdown(0));
  process.on('SIGINT', () => shutdown(0));

  backend.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`Backend exited unexpectedly with code ${code ?? 1}`);
      shutdown(code || 1);
    }
  });

  await waitForBackend(backendInternalUrl);
  console.log(`Backend healthy on ${backendInternalUrl}. Starting Next.js on port ${frontendPort}...`);

  frontend = spawn('npx', ['next', 'start', '-H', '0.0.0.0', '-p', frontendPort], {
    cwd: frontendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      BACKEND_INTERNAL_URL: backendInternalUrl,
    },
  });

  frontend.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`Frontend exited unexpectedly with code ${code ?? 1}`);
      shutdown(code || 1);
    }
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
