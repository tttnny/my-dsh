import type { SkillInvocationPolicy } from '@deepseek-ai/dsh-skill';
import { parse as parseYaml } from 'yaml';

const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function readBoolean(value: unknown, filePath: string, key: string): boolean | undefined {
  if (value === undefined || typeof value === 'boolean') return value;
  if (value === 1 || value === 0) return value === 1;
  if (typeof value === 'string') {
    const normalized = value.toLowerCase();
    if (['true', 'yes', 'on', '1'].includes(normalized)) return true;
    if (['false', 'no', 'off', '0'].includes(normalized)) return false;
  }
  throw new TypeError(filePath + ': frontmatter field "' + key + '" must be a boolean');
}

type SkillMarkdown = {
  name: string;
  description: string;
  invocation: SkillInvocationPolicy;
  content: string;
};

function isMapping(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseSkillMarkdown(raw: unknown, filePath: string): SkillMarkdown {
  const text = typeof raw === 'string' ? raw : '';
  const lines = text.split('\n');
  if ((lines[0] ?? '').replace(/\r$/, '') !== '---') {
    throw new TypeError(filePath + ': missing YAML frontmatter');
  }
  let closing = -1;
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].replace(/\r$/, '') === '---') {
      closing = index;
      break;
    }
  }
  if (closing === -1) throw new TypeError(filePath + ': unterminated YAML frontmatter');

  let fields: unknown;
  try {
    fields = parseYaml(lines.slice(1, closing).join('\n') + '\n');
  } catch (error) {
    throw new TypeError(`${filePath}: invalid YAML frontmatter: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  if (!isMapping(fields)) throw new TypeError(filePath + ': YAML frontmatter must be a mapping');
  const { name, description } = fields;
  if (typeof name !== 'string' || !SKILL_NAME.test(name)) {
    throw new TypeError(filePath + ': frontmatter requires a kebab-case name');
  }
  if (typeof description !== 'string' || description === '') {
    throw new TypeError(filePath + ': frontmatter requires a description');
  }
  const disableModelInvocation = readBoolean(fields['disable-model-invocation'], filePath, 'disable-model-invocation');
  const userInvocable = readBoolean(fields['user-invocable'], filePath, 'user-invocable');
  return {
    name,
    description,
    invocation: {
      modelInvocable: disableModelInvocation !== true,
      userInvocable: userInvocable !== false,
    },
    content: lines.slice(closing + 1).join('\n').trim(),
  };
}
