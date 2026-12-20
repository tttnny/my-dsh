import z from '@deepseek-ai/schemastery';
import { DEFAULT_FONT_PRESET, DEFAULT_PALETTE, FONT_PRESETS, PALETTES } from './shared/config.ts';

const LEGACY_FONT_PRESETS = ['obsidian'] as const;
const FONT_PRESET_INPUTS = [...FONT_PRESETS, ...LEGACY_FONT_PRESETS] as const;

export const Config = z.object({
  palette: z.union(PALETTES.map((value) => z.const(value))).default(DEFAULT_PALETTE).volatile(),
  fontPreset: z.union(FONT_PRESET_INPUTS.map((value) => z.const(value))).default(DEFAULT_FONT_PRESET).volatile(),
  markdown: z.boolean().default(true).volatile(),
  typography: z.boolean().default(true).volatile(),
  headings: z.boolean().default(true).volatile(),
  quotes: z.boolean().default(true).volatile(),
  tables: z.boolean().default(true).volatile(),
  codeBlocks: z.boolean().default(true).volatile(),
  rules: z.boolean().default(true).volatile(),
  images: z.boolean().default(true).volatile(),
  changedFiles: z.boolean().default(true).volatile(),
  presentedFiles: z.boolean().default(true).volatile(),
  bubbles: z.boolean().default(true).volatile(),
  questionReply: z.boolean().default(true).volatile(),
  processActivity: z.boolean().default(true).volatile(),
  cards: z.boolean().default(true).volatile(),
  headerTabs: z.boolean().default(true).volatile(),
  settingsNav: z.boolean().default(true).volatile(),
  workspaceActivity: z.boolean().default(true).volatile(),
  hoverPreview: z.boolean().default(true).volatile(),
});
