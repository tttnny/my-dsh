
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSkillMarkdown } from './skill-markdown.ts';

export { parseSkillMarkdown };

export const SKILL_PROVIDER_NAME = 'dsh-grilling-form';
export const SKILL_RANK = 0;
export const SKILL_SOURCE = 'plugin';
export const SKILL_NAMES = ['grilling', 'implement-spec', 'code-review', 'retro'];

/** @typedef {import('@deepseek-ai/dsh-skill').SkillResourceBase} SkillResourceBase */
/** @typedef {import('@deepseek-ai/dsh-skill').SkillDefinition} SkillDefinition */
/** @typedef {import('@deepseek-ai/dsh-skill').SkillCandidate} SkillCandidate */
/** @typedef {import('@deepseek-ai/dsh-skill').SkillProvider} SkillProvider */

/**
 * @param {URL} [baseUrl] 技能目录，默认是包根下的 skills/。
 * @returns {Map<string, SkillDefinition>} 名字到定义的映射。
 */
export function loadSkills(baseUrl = new URL('../skills/', import.meta.url), names = SKILL_NAMES) {
  const directory = resolve(fileURLToPath(baseUrl));
  /** @type {Map<string, SkillDefinition>} */
  const definitions = new Map();
  for (const name of names) {
    const skillDirectory = join(directory, name);
    const path = join(skillDirectory, 'SKILL.md');
    const parsed = parseSkillMarkdown(readFileSync(path, 'utf8'), path);
    if (parsed.name !== name) {
      throw new TypeError(path + ': frontmatter name "' + parsed.name + '" does not match its directory');
    }
    definitions.set(name, {
      name: parsed.name,
      description: parsed.description,
      invocation: parsed.invocation,
      source: SKILL_SOURCE,
      provider: SKILL_PROVIDER_NAME,
      resourceBase: { kind: 'directory', path: skillDirectory },
      path,
      content: parsed.content,
    });
  }
  return definitions;
}

/**
 * @param {Map<string, SkillDefinition>} definitions loadSkills() 的产物。
 * @returns {SkillProvider} provider。
 */
export function createSkillProvider(definitions) {
  return {
    name: SKILL_PROVIDER_NAME,
    async list() {
      return [...definitions.values()].map(({ content, ...summary }) => ({
        ...summary,
        rank: SKILL_RANK,
        locator: summary.name,
      }));
    },
    async get(candidate) {
      return typeof candidate.locator === 'string' ? definitions.get(candidate.locator) : undefined;
    },
  };
}
