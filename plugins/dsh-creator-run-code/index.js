import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { creatorToolRegistry, renderCreatorSdk } from './registry.js';
import { recordWorkflows } from './workflow.js';

export const name = 'creator-run-code';
export const inject = ['profileContext', 'agents', 'agentPresets', 'tools', 'systemPrompt', 'ptcRuntime', 'workingDirectory'];

function mount(agent, PtcToolRegistry, NativeToolRegistry) {
  const owner = agent.ctx;
  const program = new PtcToolRegistry(owner, { name: 'run_code', host: 'bound' });
  const native = new NativeToolRegistry('Creator tool registrations');
  const registry = creatorToolRegistry(program, native);
  owner.effect(function* () {
    yield owner.tools.setRoot(registry);
    yield owner.systemPrompt.section({
      name: 'tools:ptc-only',
      order: owner.systemPrompt.getSectionOrder('PTC_ONLY'),
      interpolate: false,
      text: ({ toolStep }) => {
        if (!program.declaredBy(toolStep)) return '';
        const direct = toolStep.declarations.filter(tool => tool.name !== 'run_code').map(tool => `\`${tool.name}\``);
        return direct.length > 0
          ? `Call ${direct.join(', ')} directly as shown in their tool schemas. Call every SDK binding through \`run_code\`.`
          : 'Call all tools through the SDK bindings in `run_code`.';
      },
    });
    yield owner.systemPrompt.section({
      name: 'tools:sdk',
      order: owner.systemPrompt.getSectionOrder('TOOLS_SDK'),
      interpolate: false,
      text: ({ toolStep }) => program.declaredBy(toolStep) ? renderCreatorSdk(program.renderSdk(toolStep)) : '',
    });
    recordWorkflows(owner);
  });
}

export async function apply(ctx) {
  const requireFromDsh = createRequire(ctx.profileContext.installAnchor);
  const [{ PtcToolRegistry }, { NativeToolRegistry }] = await Promise.all([
    import(pathToFileURL(requireFromDsh.resolve('@deepseek-ai/dsh-tool-registry-ptc')).href),
    import(pathToFileURL(requireFromDsh.resolve('@deepseek-ai/dsh-tools/pipeline')).href),
  ]);
  const pending = new WeakSet();
  ctx.on('agent/created', ({ agent }) => {
    pending.add(agent);
  });
  ctx.on('session/event', (session, event) => {
    if (event.type !== 'turn/start') return;
    const agent = ctx.agents.get(session.id);
    if (!agent || agent.session !== session || !pending.delete(agent)) return;
    if (ctx.agentPresets.composedPreset(agent.ctx) === 'cordis') mount(agent, PtcToolRegistry, NativeToolRegistry);
  });
}
