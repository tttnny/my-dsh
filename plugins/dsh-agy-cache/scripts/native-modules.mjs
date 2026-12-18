import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export function upstream(file) {
  const base = process.env.AGY_TUI_DIR || dirname(fileURLToPath(import.meta.resolve('@magpie-community/opencode-agy-tui-auth')));
  const manifest = JSON.parse(readFileSync(resolve(base, 'package.json'), 'utf8'));
  if (manifest.name !== '@magpie-community/opencode-agy-tui-auth') throw Error('Unexpected agy-tui package');
  return import(pathToFileURL(resolve(base, file)).href);
}

export function nativeModule(pkg, override) {
  return import(override ? pathToFileURL(resolve(override)).href : pkg);
}
