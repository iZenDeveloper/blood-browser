import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { FILES } from './paths.mjs';
import { api } from './client.mjs';


export async function runScript(code) {
  const { c, globals, report, used } = await api(); let status = 0;
  try {
    // A module of its own: top-level await and imports of node: and absolute paths work.
    const file = path.join(FILES, `run-${randomUUID()}.mjs`);
    fs.writeFileSync(file, code, { mode: 0o600 });
    try { Object.assign(globalThis, globals); await import(pathToFileURL(file)); } finally { fs.rmSync(file, { force: true }); }
  } catch (e) { console.error(e.stack?.includes(e.message) && !e.code ? e.stack.split('\n').slice(0, 4).join('\n') : `${e.code ? `${e.code}: ` : ''}${e.message}`); status = 1; }
  if (used.size) await report().then((l) => console.log(l), () => {});
  c.close();
  // The script is over, whatever timers it left behind.
  process.exitCode = status; process.stderr.write('', () => process.stdout.write('', () => process.exit(status)));
  return status;
}
