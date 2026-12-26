// Finds a Blood Browser and starts it on a pipe, so no debugging port is ever open.
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FILES, HOME, PROFILE } from './paths.mjs';

const executable = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };

/** Whether a file is a program for this system. Intel Macs often have arm64 ones about: upstream publishes no other. */
export function built(file, platform = process.platform, arch = process.arch) {
  const b = Buffer.alloc(20), fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, b, 0, 20, 0); } finally { fs.closeSync(fd); }
  if (platform === 'darwin') return b.readUInt32LE(0) === 0xfeedfacf && b.readUInt32LE(4) === (arch === 'arm64' ? 0x0100000c : 0x01000007);
  return b.readUInt32BE(0) === 0x7f454c46 && b.readUInt16LE(18) === (arch === 'arm64' ? 0xb7 : 0x3e);
}

export function findNative(cfg) {
  if (cfg.browser === 'docker') return '';
  if (cfg.browser) {
    if (!executable(cfg.browser)) throw new Error(`No executable browser at ${cfg.browser}`);
    return cfg.browser;
  }
  const dirs = [path.join(HOME, 'bin'), path.join(os.homedir(), '.local/bin'), ...(process.env.PATH || '').split(path.delimiter)];
  for (const d of dirs) if (d && executable(path.join(d, 'blood-browser'))) {
    const p = path.join(d, 'blood-browser');
    // npm's launcher is a script that would not pass the pipe on.
    if (built(p)) return p;
  }
  const pkg = `@context-dot-dev/blood-browser-${process.platform}-${process.arch}`;
  for (const from of [import.meta.url, path.join(process.cwd(), 'x.js')]) {
    try {
      const root = path.dirname(createRequire(from).resolve(`${pkg}/package.json`));
      for (const p of ['bin/blood-browser', 'blood-browser']) if (executable(path.join(root, p))) return path.join(root, p);
    } catch { /* not installed here */ }
  }
  return '';
}

const docker = (args, opts = {}) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

function colimaProfile() {
  try {
    const all = execFileSync('colima', ['list', '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 })
      .split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((p) => !p.runtime || p.runtime === 'docker').map((p) => p.name);
    return all.includes('default') ? 'default' : all[0] || '';
  } catch { return ''; }
}

function ensureDocker(log) {
  try { docker(['info', '--format', '{{.ServerVersion}}'], { timeout: 15000 }); return; } catch (e) {
    if (e.code === 'ENOENT') throw new Error('No blood-browser program for this system and no Docker. Install one of them, or set BLOOD_BROWSER.');
  }
  let context = '';
  try { context = docker(['context', 'show']).trim(); } catch { /* old docker */ }
  // Stopping Colima switches the context back to "default", so its profile counts too.
  const profile = context.startsWith('colima') ? context.slice(7) || 'default' : colimaProfile();
  if (!profile) throw new Error('Docker is installed but not running. Start it and try again.');
  log(`starting colima (${profile})`);
  execFileSync('colima', ['start', '-p', profile], { stdio: 'ignore', timeout: 300000 });
}

export function launch(cfg, log) {
  const native = findNative(cfg);
  const flags = ['--remote-debugging-pipe', '--no-startup-window', `--window-size=${cfg.viewport.width},${cfg.viewport.height}`];
  if (cfg.proxy) flags.push(`--proxy-server=${cfg.proxy}`);
  if (cfg.lang) flags.push(`--lang=${cfg.lang}`);
  if (native) {
    log(`native ${native}`);
    const child = spawn(native, [...flags, `--user-data-dir=${PROFILE}`], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
    return { child, input: child.stdio[3], output: child.stdio[4], kind: 'native', stop: () => child.kill() };
  }
  ensureDocker(log);
  const name = `blood-lite-${process.pid}`;
  const uid = process.getuid?.() ?? 65534, gid = process.getgid?.() ?? 65534;
  log(`docker ${cfg.image} as ${name}`);
  // A limit of its own: a page that eats memory must not take other containers down with it.
  // The pipe is the container's stdin and stdout: nothing is published. The files directory has the same path inside.
  const child = spawn('docker', ['run', '-i', '--rm', '--init', '--name', name, '--user', `${uid}:${gid}`,
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--add-host', 'host.docker.internal:host-gateway',
    '-v', `${PROFILE}:/profile`, '-v', `${FILES}:${FILES}`, ...(cfg.dockerBrowser ? ['-v', `${cfg.dockerBrowser}:/usr/local/bin/blood-browser:ro`] : []),
    '--memory', cfg.dockerMemory, '--memory-swap', cfg.dockerMemory, '-e', 'HOME=/tmp', '--entrypoint', 'bash', cfg.image,
    '-c', 'exec blood-browser "$@" 3<&0 4>&1 </dev/null 1>&2', 'blood-lite', ...flags, '--user-data-dir=/profile',
  ], { stdio: ['pipe', 'pipe', 'pipe'] });
  return {
    child, input: child.stdin, output: child.stdout, kind: 'docker',
    stop: () => { try { docker(['stop', '-t', '5', name], { timeout: 20000 }); } catch { child.kill(); } },
  };
}
