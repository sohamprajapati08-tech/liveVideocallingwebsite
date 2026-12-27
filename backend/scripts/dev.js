import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

function launch(name, args) {
  const child = spawn(npmCmd, args, {
    stdio: 'inherit',
    env: process.env,
    shell: isWindows,
  });
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[dev] ${name} exited with code ${code}`);
    }
  });
  return child;
}

console.log('[dev] Starting SP CONNECT backend (:4000) and frontend (:5173)...');
const backend = launch('backend', ['run', 'dev:backend']);
const frontend = launch('frontend', ['run', 'dev:frontend']);

function cleanup() {
  backend.kill();
  frontend.kill();
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
