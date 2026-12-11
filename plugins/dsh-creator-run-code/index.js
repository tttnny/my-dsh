import { AsyncLocalStorage } from 'node:async_hooks';

export const name = 'creator-run-code-workflow-records';
export const inject = ['tools', 'workflowEngine'];

export function apply(ctx) {
  const dispatch = new AsyncLocalStorage();
  const sessions = new Map();

  function append(session, event, data) {
    try {
      session.append(event, data);
      return true;
    } catch (error) {
      ctx.logger.warn(`creator-run-code: ${event} recording failed`, error);
      return false;
    }
  }

  ctx.on('tools/execute', (exec, next) => {
    const session = exec.agent?.session;
    if (exec.name !== 'workflow' || exec.parent === undefined || session === undefined) return next();
    return dispatch.run({ session, name: exec.arguments?.meta?.name }, next);
  });

  ctx.on('workflow/start', (info) => {
    const call = dispatch.getStore();
    if (call?.session === undefined || call.name !== info.meta.name) return;
    const { session } = call;
    call.session = undefined;
    if (append(session, 'tool-workflow/run-start', { runId: info.id, name: info.meta.name })) {
      sessions.set(info.id, session);
    }
  });

  function recordMember(event, info, member) {
    const session = sessions.get(info.id);
    if (session && !append(session, event, { runId: info.id, ...member })) sessions.delete(info.id);
  }

  ctx.on('workflow/agent-start', (info, { seq, label, phase, childId }) => {
    recordMember('tool-workflow/agent-start', info, { seq, label, ...(phase === undefined ? {} : { phase }), childId });
  });
  ctx.on('workflow/agent-end', (info, { seq, outcome }) => {
    recordMember('tool-workflow/agent-end', info, { seq, outcome });
  });
  ctx.on('workflow/end', (info, { stopReason }) => {
    const session = sessions.get(info.id);
    sessions.delete(info.id);
    if (session) append(session, 'tool-workflow/run-end', { runId: info.id, stopReason });
  });
  ctx.effect(() => () => {
    sessions.clear();
    dispatch.disable();
  });
}
