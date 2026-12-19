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

export function toWire(messages) {
  return messages.map(m => {
    const texts = m.content.filter(b => b.type === 'text').map(b => b.text);
    const calls = m.content.filter(b => b.type === 'tool-call').map(b => ({
      id: b.id, type: 'function', function: { name: b.name, arguments: b.arguments },
    }));
    if (m.role === 'assistant') return { role: 'assistant', content: texts.join('\n'), ...(calls.length ? { tool_calls: calls } : {}) };
    if (m.role === 'tool') return { role: 'tool', tool_call_id: m.toolCallId, content: texts.join('\n'), ...(m.isError ? { is_error: true } : {}) };
    return { role: m.role, content: texts.join('\n') };
  });
}
