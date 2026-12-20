import { AsyncLocalStorage } from 'node:async_hooks';

export const RECORDING_FAILURE_NOTICE = '工作流记录写入失败，此卡可能不完整';

function isBackgroundResult(result) {
  if (result === null || typeof result !== 'object') return false;
  if (result.kind === 'background') return true;
  const value = result.value;
  return value !== null && typeof value === 'object' && value.kind === 'background';
}

export function recordWorkflows(ctx) {
  const dispatch = new AsyncLocalStorage();
  const sessions = new Map();
  const failureNoticeSent = new WeakSet();

  function notifyRecordingFailure(session) {
    if (failureNoticeSent.has(session)) return;
    failureNoticeSent.add(session);
    try {
      session.append('creator-run-code/recording-failure', { message: RECORDING_FAILURE_NOTICE });
    } catch {
    }
  }

  function append(session, event, data) {
    try {
      session.append(event, data);
      return true;
    } catch (error) {
      ctx.logger.warn(`creator-run-code: ${event} recording failed`, error);
      notifyRecordingFailure(session);
      return false;
    }
  }

  ctx.on('tools/execute', (exec, next) => {
    const session = exec.agent?.session;
    const name = exec.arguments?.meta?.name;
    if (exec.parent === undefined || session === undefined || typeof name !== 'string') return next();
    const store = { session, name, callId: exec.callId, runId: undefined };
    const settle = () => {
      if (store.runId !== undefined) sessions.delete(store.runId);
    };
    let result;
    try {
      result = dispatch.run(store, next);
    } catch (error) {
      settle();
      throw error;
    }
    if (result !== null && (typeof result === 'object' || typeof result === 'function')
      && typeof result.then === 'function') {
      return result.then(
        (value) => {
          if (exec.arguments?.run_in_background !== true && !isBackgroundResult(value)) settle();
          return value;
        },
        (error) => {
          settle();
          throw error;
        },
      );
    }
    if (exec.arguments?.run_in_background !== true && !isBackgroundResult(result)) settle();
    return result;
  });

  ctx.on('workflow/start', (info) => {
    const call = dispatch.getStore();
    if (call?.session === undefined || call.name !== info.meta.name) return;
    const { session } = call;
    call.session = undefined;
    call.runId = info.id;
    if (append(session, 'tool-workflow/run-start', { runId: info.id, name: info.meta.name })) {
      sessions.set(info.id, session);
      if (call.callId !== undefined) {
        append(session, 'creator-run-code/workflow-origin', { runId: info.id, callId: call.callId });
      }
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
