// يشغّل خادم API وشبكة تطوير Vite معًا بأمر واحد: npm run dev
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const processes = [];

function run(label, command, args, color) {
  const child = spawn(command, args, { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  const prefix = color ? `\x1b[${color}m[${label}]\x1b[0m` : `[${label}]`;
  const forward = (stream, out) => {
    let buffer = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) out(`${prefix} ${line}`);
    });
    stream.on('end', () => { if (buffer.trim()) out(`${prefix} ${buffer}`); });
  };
  forward(child.stdout, console.log);
  forward(child.stderr, console.error);
  child.on('exit', (code) => {
    console.log(`${prefix} exited with code ${code}`);
    if (code !== 0 && code !== null) shutdown(code);
  });
  processes.push(child);
  return child;
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of processes) {
    try { child.kill(); } catch { /* already gone */ }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('exit', () => shutdown(0));

// 36 = أزرق فاتح، 35 = أرجواني
run('api', process.execPath, ['server/index.js'], 36);
run('web', process.execPath, [path.join('node_modules', 'vite', 'bin', 'vite.js')], 35);
