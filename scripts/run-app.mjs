import { spawn } from 'node:child_process';

const isProd = process.argv.includes('--prod');
const webPort = process.env.PORT || '3000';
const apiPort = process.env.API_PORT || '3001';

const apiArgs = isProd
  ? ['src/server.js']
  : ['--watch-path=src/services.js', '--watch-path=src/stage2.js', '--watch-path=src/cancel.js', '--watch-path=src/telegram.js', '--watch-path=src/admin.js', '--watch-path=src/reports.js', '--watch-path=src/teacher-reports.js', '--watch-path=src/server.js', 'src/server.js'];

const apiProc = spawn(process.execPath, apiArgs, {
  stdio: 'inherit',
  env: { ...process.env, PORT: apiPort },
});

const nextBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const nextCmd = isProd ? ['next', 'start', '-p', webPort] : ['next', 'dev', '-p', webPort];

const webProc = spawn(nextBin, nextCmd, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, PORT: webPort, API_PORT: apiPort, BACKEND_URL: `http://127.0.0.1:${apiPort}` },
});

const shutdown = (code = 0) => {
  try { apiProc.kill(); } catch {}
  try { webProc.kill(); } catch {}
  process.exit(code);
};

apiProc.on('exit', code => {
  if (code && code !== 0) shutdown(code);
});
webProc.on('exit', code => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
