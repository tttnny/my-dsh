import z from '@deepseek-ai/schemastery';
import { DEFAULT_FONT_PRESET, DEFAULT_PALETTE, FONT_PRESETS, PALETTES } from './shared/config.ts';

const LEGACY_FONT_PRESETS = ['obsidian'] as const;
const FONT_PRESET_INPUTS = [...FONT_PRESETS, ...LEGACY_FONT_PRESETS] as const;

export const Config = z.object({
  palette: z.union(PALETTES.map((value) => z.const(value))).default(DEFAULT_PALETTE).volatile(),
  fontPreset: z.union(FONT_PRESET_INPUTS.map((value) => z.const(value))).default(DEFAULT_FONT_PRESET).volatile(),
  blocks: z.boolean().default(true).volatile(),
  codeBlocks: z.boolean().default(true).volatile(),
  bubbles: z.boolean().default(true).volatile(),
  changedFiles: z.boolean().default(true).volatile(),
  headerTabs: z.boolean().default(true).volatile(),
  workspaceActivity: z.boolean().default(true).volatile(),
  hoverPreview: z.boolean().default(true).volatile(),
  markdown: z.boolean().volatile(),
  typography: z.boolean().volatile(),
  headings: z.boolean().volatile(),
  quotes: z.boolean().volatile(),
  tables: z.boolean().volatile(),
  rules: z.boolean().volatile(),
  images: z.boolean().volatile(),
  presentedFiles: z.boolean().volatile(),
  questionReply: z.boolean().volatile(),
  processActivity: z.boolean().volatile(),
  settingsNav: z.boolean().volatile(),
});
