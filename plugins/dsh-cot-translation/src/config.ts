import z from '@deepseek-ai/schemastery';

export const Config = z.object({
  thirdPartyTranslation: z.boolean().default(true).volatile(),
});
