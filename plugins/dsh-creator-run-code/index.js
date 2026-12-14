import { recordWorkflows } from './workflow.js';

export const name = 'creator-run-code';

export function apply(ctx, config) {
  if (config?.carrier === true) return;
  recordWorkflows(ctx);
}
