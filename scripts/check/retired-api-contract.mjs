#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot } from '../../tools/lib/repo.mjs';
import { requireParser } from './comments.mjs';

function propName(p, ts) {
  if ((ts.isPropertyAssignment(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isMethodSignature(p))
      && (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name))) return p.name.text;
  return undefined;
}

function objectProps(node, ts) {
  return node && ts.isObjectLiteralExpression(node) ? node.properties.filter(ts.isPropertyAssignment) : [];
}

export function inspectRetiredApiSource(path, text, ts = requireParser()('typescript')) {
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, /\.tsx$/u.test(path) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const issues = [];
  const loc = node => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const add = (node, message) => issues.push({ line: loc(node), message });
  const removedAccountTypes = new Set(['AccountRequestCredential', 'ChatHistoryExportAccess', 'ChatHistoryExport', 'ChatHistoryExportRequestOutcome']);
  const hasCreateMode = obj => obj.properties.some(p => (ts.isShorthandPropertyAssignment(p) && p.name.text === 'createMode') || propName(p, ts) === 'createMode' || ts.isSpreadAssignment(p));

  const classMembers = new Map();
  (function collectClasses(n) {
    if (ts.isClassLike(n)) {
      const name = n.name?.text ?? `<anon@${loc(n)}>`;
      const bases = (n.heritageClauses ?? []).flatMap(h => h.types.map(t => t.expression.getText(sf).split('.').pop()));
      const members = new Set(n.members.map(m => propName(m, ts) ?? (ts.isMethodDeclaration(m) && ts.isIdentifier(m.name) ? m.name.text : undefined)).filter(Boolean));
      classMembers.set(name, { bases, members });
    }
    ts.forEachChild(n, collectClasses);
  })(sf);

  function hasInheritedMember(className, member, seen = new Set()) {
    if (seen.has(className)) return false;
    seen.add(className);
    const info = classMembers.get(className);
    if (!info) return false;
    if (info.members.has(member)) return true;
    return info.bases.some(base => hasInheritedMember(base, member, seen));
  }

  function inCapabilitiesContext(node) {
    let cur = node.parent;
    while (cur && ts.isObjectLiteralExpression(cur)) {
      const parent = cur.parent;
      if (parent && ts.isPropertyAssignment(parent) && propName(parent, ts) === 'capabilities') return true;
      if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) && /capabilit/iu.test(parent.name.text)) return true;
      cur = cur.parent;
      while (cur && (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur))) cur = cur.parent;
    }
    return false;
  }

  (function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      const spec = node.moduleSpecifier.text;
      const bindings = node.importClause?.namedBindings;
      const names = bindings && ts.isNamedImports(bindings) ? bindings.elements.map(el => el.propertyName ? el.propertyName.text : el.name.text) : [];
      if (spec === '@deepseek-ai/dsh-deepseek-account/types') {
        const hit = names.find(n => removedAccountTypes.has(n) || n.startsWith('AccountNotification'));
        if (hit) add(node, `${spec} 不再导出 ${hit}（账号/通知类型迁移见 deepseek-credential-sources）`);
      }
      if ((spec === '@deepseek-ai/dsh-bash-local' && names.includes('assertServiceableBashConfig'))
          || (spec === '@deepseek-ai/dsh-pwsh-local' && names.includes('assertServiceablePwshConfig'))) {
        add(node, `${spec} 不再导出 assertServiceableBashConfig/assertServiceablePwshConfig，改用已挂载提供方的 ctx.shell.resolve(request) 校验（local-shell-providers）`);
      }
    }
    if (ts.isPropertyAssignment(node)) {
      const key = propName(node, ts);
      if (key === 'resolveRequestCredential') {
        add(node, `deepseekAccount.resolveRequestCredential 已移除，测试替身应改用 ctx.deepseekAuth.registerSource 注册来源（deepseek-credential-sources）`);
      }
      if (key === 'executionMode' && ts.isStringLiteralLike(node.initializer)
          && ['persistent-in-memory', 'per-call'].includes(node.initializer.text)) {
        add(node, `executionMode '${node.initializer.text}' 已从 PTC runtime 移除（0.4.0 固定使用 scoped-repl）`);
      }
      if (key === 'outputSchema' && node.initializer.kind === ts.SyntaxKind.TrueKeyword && inCapabilitiesContext(node)) {
        add(node, `capabilities.outputSchema 已从 SubagentCapabilities 移除（subagent-results），结构化输出结果改走普通 result 文本/structured 外部封装约定`);
      }
      if (key === 'parentSource') {
        add(node, `agents.create 不接受 parentSource（agent-factory-start）`);
      }
    }
    if (ts.isStringLiteralLike(node)) {
      if (node.text === 'session/page') add(node, `'session/page' 端点已移除，改用 session/events 相关接口（session-history-events）`);
      if (node.text === 'agent/request-error') add(node, `'agent/request-error' 事件已移除，改用 waterfall 'agent/request-finish' 并检查结束原因`);
      if (node.text === 'STRUCTURED_OUTPUT_TOOL') add(node, `'STRUCTURED_OUTPUT_TOOL' 已随 subagent 结构化输出旧接口移除`);
      if (node.text === 'SOURCE_DISPOSAL_FAILED') add(node, `'SOURCE_DISPOSAL_FAILED' 已从 Schedule SourceErrorCode 移除，清理失败由 Cordis 分别报告（schedule-cleanup）`);
      if (node.text === 'MCP_INSTRUCTIONS_TOO_LARGE') add(node, `'MCP_INSTRUCTIONS_TOO_LARGE' 已从 McpLocalErrorCode 移除，超限指令改为截断（mcp-oversized-instructions）`);
      if (node.text === '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/text') add(node, `内置纯文本渲染器 ID 已移除，改用 '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/code'（sidebar-text-preview）`);
    }
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'pendingSubmissions') {
      add(node, `SessionSnapshot.pendingSubmissions 已替换为对账后的 session.inbox（InboxDisplay）（inbox-admitting-projection）`);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const owner = node.expression.expression.getText(sf);
      if (method === 'recompose' && (owner === 'agentPresets' || owner.endsWith('.agentPresets'))) {
        add(node, `agentPresets.recompose 已移除，改用 await agentPresets.select(agent, id) 并处理 agent-preset/locked（agent-preset-select）`);
      }
      if ((method === 'writeText' || method === 'writeBytes') && (owner === 'fs' || owner.endsWith('.fs'))) {
        const opts = node.arguments[2];
        if (node.arguments.length < 3) {
          add(node, `${method} 第三参 options（含 createMode）在 0.4.1 必填，省略会抛 FS_INVALID_ARGUMENT（file-creation-mode）`);
        } else if (ts.isObjectLiteralExpression(opts) && !hasCreateMode(opts)) {
          add(node, `${method} options 必须含 createMode（0o000–0o777），仅传 expected 守卫会抛 FS_INVALID_ARGUMENT（file-creation-mode）`);
        }
      }
      if (['resolveRequestCredential', 'openChatHistoryExport', 'getNotifications', 'getNotificationContent', 'reportNotificationEvent'].includes(method)
          && (owner === 'deepseekAccount' || owner.endsWith('.deepseekAccount'))) {
        add(node, `ctx.deepseekAccount.${method} 已在 0.4.1 移除（凭据改用 ctx.deepseekAuth.authorize，通知改用 deepseekAccountNotifications / remote.accountNotifications，导出见 deepseek-credential-sources）`);
      }
      if (method === 'getSectionOrder') {
        const a0 = node.arguments[0];
        const token = a0 && (ts.isStringLiteralLike(a0) ? a0.text : ts.isPropertyAccessExpression(a0) ? a0.name.text : undefined);
        if (token === 'TOOL_WORKFLOW' || token === 'TOOL_RALPH') {
          add(node, `getSectionOrder('${token}') 引用的 workflow/ralph 分区已随 0.4.0 移除`);
        }
      }
      if (method === 'create' && (owner === 'ctx.agentLoop' || owner.endsWith('.agentLoop') || owner === 'agentLoop')) {
        add(node, `agentLoop.create 已移除，改用 ctx.agents.create({ sessionId, ... }) 并取返回 handle.agent`);
      }
      if (method === 'create' && (owner === 'ctx.agents' || owner.endsWith('.agents') || owner === 'agents')) {
        for (const p of objectProps(node.arguments[0], ts)) {
          const key = propName(p, ts);
          if (key === 'inheritedEventCount' && ts.isNumericLiteral(p.initializer) && Number(p.initializer.text) > 0) {
            add(p, `agents.create 不接受 inheritedEventCount > 0（agent-factory-start）`);
          }
          if (key === 'seed' && ts.isArrayLiteralExpression(p.initializer) && p.initializer.elements.length > 0) {
            add(p, `agents.create 不接受非空 seed（fork/导入历史改用 sessionData.create 或 readonlyView().fork）`);
          }
          if (key === 'meta') {
            for (const mp of objectProps(p.initializer, ts)) {
              if (propName(mp, ts) === 'isSeeded' && mp.initializer.kind === ts.SyntaxKind.TrueKeyword) {
                add(mp, `agents.create 不接受 meta.isSeeded: true`);
              }
            }
          }
        }
      }
      if (method === 'createFromData') {
        if (objectProps(node.arguments[1], ts).some(p => propName(p, ts) === 'mode')) {
          add(node.arguments[1], `createFromData 第二参 options.mode 已删除（AgentStartOptions）`);
        }
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
        && (node.expression.name.text === 'getSectionOrder' || node.expression.name.text === 'call')) {
      const token = node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) ? node.arguments[0].text : undefined;
      if (node.expression.name.text === 'call' && token === 'session/page') {
        add(node, `remote 调用 'session/page' 端点已移除`);
      }
    }
    if (ts.isCallExpression(node) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])
        && node.arguments[0].text === 'workspace/session-stop' && node.arguments[1] && ts.isFunctionLike(node.arguments[1])) {
      const p0 = node.arguments[1].parameters[0];
      if (p0 && ts.isObjectBindingPattern(p0.name)) {
        for (const el of p0.name.elements) {
          const name = ts.isIdentifier(el.propertyName ?? el.name) ? (el.propertyName ?? el.name).text : '';
          if (name === 'sessionId') add(el, `'workspace/session-stop' 负载改为 { sessionIds }（数组），不再解构单个 sessionId`);
        }
      }
    }
    if (ts.isClassLike(node)) {
      const bases = (node.heritageClauses ?? []).flatMap(h => h.types.map(t => t.expression.getText(sf).split('.').pop()));
      if (bases.includes('SessionPersistence')) {
        for (const req of ['capabilities', 'reserveDeletion']) {
          if (!hasInheritedMember(node.name?.text, req)) add(node, `SessionPersistence 子类缺少 0.4.0 抽象成员 ${req}()`);
        }
      }
      if (bases.includes('JobRegistry') && !hasInheritedMember(node.name?.text, 'detach')) {
        add(node, `JobRegistry 子类缺少 0.4.0 抽象方法 detach(id, caller?)`);
      }
    }
    ts.forEachChild(node, visit);
  })(sf);
  return issues;
}

function walkSourceFiles(dir, root, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['node_modules', 'lib', 'dist', 'tmp', 'archive'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkSourceFiles(full, root, out);
    else {
      const rel = relative(root, full).split('\\').join('/');
      if (!/\/upstream\/client\.js$/u.test(rel) && /\.(?:[cm]?[jt]sx?)$/u.test(rel)) out.push(rel);
    }
  }
}

export function runRetiredApiContract(root = repoRoot(import.meta.dirname)) {
  const ts = requireParser()('typescript');
  const files = [];
  walkSourceFiles(join(root, 'plugins'), root, files);
  const issues = [];
  for (const rel of files.sort()) {
    for (const item of inspectRetiredApiSource(rel, readFileSync(join(root, rel), 'utf8'), ts)) {
      issues.push({ file: rel, line: item.line, message: item.message });
    }
  }
  return issues;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/retired-api-contract.mjs');
    console.log('检查 0.4.0 与 0.4.1 已移除的调用参数、服务方法、事件名、端点与抽象子类成员（含 .mjs 测试桩，纯离线 AST）。');
  } else {
    const issues = runRetiredApiContract();
    for (const issue of issues) console.error(`✗ ${issue.file}:${issue.line} ${issue.message}`);
    if (issues.length) process.exitCode = 1;
    else console.log('✓ 0.4.x 调用参数与事件契约静态检查通过');
  }
}
