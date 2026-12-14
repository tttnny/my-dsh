import z from '@deepseek-ai/schemastery';

export const Config = z.object({
  serif: z.boolean().default(true).volatile(),
  sans: z.boolean().default(true).volatile(),
  mono: z.boolean().default(true).volatile(),
  preload: z.boolean().default(true).volatile(),
});
