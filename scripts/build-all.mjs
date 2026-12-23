import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();

function run(cmd, cwd) {
  console.log(`\n> [${path.relative(rootDir, cwd) || '.'}] ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit', env: process.env });
}

const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');

if (!existsSync(path.join(backendDir, 'node_modules'))) {
  run('npm ci', backendDir);
}
run('npm run contract:emit', backendDir);
run('npm run build', backendDir);

if (!existsSync(path.join(frontendDir, 'node_modules'))) {
  run('npm ci', frontendDir);
}
run('npm run build', frontendDir);
