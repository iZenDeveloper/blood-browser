import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HOME = path.resolve(process.env.BLOOD_LITE_HOME || path.join(os.homedir(), '.blood-lite'));
export const SOCKET = path.join(HOME, 'daemon.sock');
export const LOG = path.join(HOME, 'daemon.log');
export const PROFILE = path.join(HOME, 'profile');
/** Shared with the container when the browser runs in Docker: downloads out, uploads in. */
export const FILES = path.join(HOME, 'files');

export function prepare() {
  for (const dir of [HOME, PROFILE, FILES]) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(HOME, 0o700);
}

/** ~/.blood-lite/config.json, overridden by the environment. */
export function config() {
  let file = {};
  try { file = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw new Error(`config.json: ${e.message}`); }
  const env = process.env;
  return {
    browser: env.BLOOD_BROWSER || file.browser || '',
    image: env.BLOOD_LITE_IMAGE || file.image || 'ghcr.io/context-dot-dev/blood-browser:0.1.12',
    dockerBrowser: env.BLOOD_LITE_DOCKER_BROWSER || file.dockerBrowser || '',
    dockerMemory: env.BLOOD_LITE_DOCKER_MEMORY || file.dockerMemory || '1400m',
    viewHost: env.BLOOD_LITE_VIEW_HOST || file.viewHost || '127.0.0.1',
    viewPort: Number(env.BLOOD_LITE_VIEW_PORT ?? file.viewPort ?? 9388),
    viewport: file.viewport || { width: 1280, height: 800 },
    proxy: env.BLOOD_LITE_PROXY || file.proxy || '',
    lang: file.lang || '',
    idleMinutes: Number(env.BLOOD_LITE_IDLE_MINUTES ?? file.idleMinutes ?? 30),
  };
}
