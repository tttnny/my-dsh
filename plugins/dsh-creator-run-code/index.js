import { recordWorkflows } from './workflow.js';

export const name = 'creator-run-code';
export const inject = ['systemPrompt'];

export function apply(ctx) {
  recordWorkflows(ctx);
  ctx.systemPrompt.section({
    name: 'creator-run-code:cua',
    order: ctx.systemPrompt.getSectionOrder('TOOL_COMPUTER_USE') + 1,
    interpolate: false,
    text: ({ toolStep }) => toolStep?.declarations.some(tool => tool.name === 'run_code')
      ? 'If the SDK lists cua_run_code, call await tools.cua_run_code({ code, description }) inside run_code. Only the inner program has global cua. Call other SDK tools in the outer program.'
      : '',
  });
}
