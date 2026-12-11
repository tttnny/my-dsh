const directTools = new Set(['ask_user_question', 'exit_plan_mode', 'plugin_manager']);
export function creatorToolRegistry(program, native) {
  program.include({
    get: (name, scope) => directTools.has(name) ? undefined : native.get(name, scope),
    getAll: scope => native.getAll(scope).filter(tool => !directTools.has(tool.name)),
  });

  return {
    register: tool => native.register(tool),
    include: source => native.include(source),
    get: (name, scope) => directTools.has(name) ? native.get(name, scope) : program.get(name, scope),
    getAll: scope => [...program.getAll(scope), ...native.getAll(scope).filter(tool => directTools.has(tool.name))],
  };
}

export function renderCreatorSdk(sdk) {
  return sdk.replace('Call other session tools directly outside cua_run_code.',
    'Call this binding from run_code. Use the global cua in the inner program and use the outer SDK or the advertised direct schemas for other session tools.');
}
