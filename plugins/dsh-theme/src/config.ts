import z from '@deepseek-ai/schemastery';

export const Config = z.object({
  warm: z.boolean().default(true).volatile(),
  fonts: z.boolean().default(false).volatile(),
  serif: z.boolean().default(true).volatile(),
  sans: z.boolean().default(true).volatile(),
  mono: z.boolean().default(true).volatile(),
  preload: z.boolean().default(true).volatile(),
});
