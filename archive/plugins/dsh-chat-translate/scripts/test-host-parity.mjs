import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import ts from 'typescript';

const HOST_ROOT = process.env.DSH_SOURCE_DIR || process.env.DSH_CHECKOUT || '/Users/tny/Desktop/work/github/deepseek-harness';
const PLUGIN_ROOT = path.join(import.meta.dirname, '..');

const HOST_FILE = 'packages/client/ui-chat/src/client/chat/AssistantMarkdown.tsx';
const HOST_REGISTRATION_FILE = 'packages/client/ui-chat/src/client/chat/register-node-renderers.ts';
const HOST_ANSWER_FILE = 'packages/client/ui-chat/src/client/conversation-nodes/turn-process.ts';

let passed = 0;
let total = 0;
async function test(name, fn) {
  total++;
  try {
    await fn();
    console.log('  ok   ' + name);
    passed++;
  } catch (err) {
    console.error('  FAIL ' + name + ':', err.message);
    throw err;
  }
}

try {
  await fs.access(path.join(HOST_ROOT, 'packages'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  console.log(`─ host parity: 跳过（${HOST_ROOT} 下没找到 DSH 源码；用 DSH_SOURCE_DIR 指定）`);
  process.exit(0);
}

async function readRequiredSource(root, file) {
  const filename = path.join(root, file);
  try {
    return await fs.readFile(filename, 'utf-8');
  } catch (error) {
    throw new Error(`无法读取兼容检查所需源码 ${filename}（${error.code}）`, { cause: error });
  }
}

console.log('=== 宿主渲染一致性 ===');
console.log('  宿主源码: ' + path.join(HOST_ROOT, HOST_FILE));

const hostSource = await readRequiredSource(HOST_ROOT, HOST_FILE);
const ourSource = await readRequiredSource(PLUGIN_ROOT, 'src/client/chat/row-plan.ts');

const parseTypeScript = (file, source) => ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);

const propertyValue = (object, name) => object.properties.findLast(property =>
  ts.isPropertyAssignment(property) &&
  (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
  property.name.text === name
)?.initializer;

function answerRowPriority(file, source) {
  const registrations = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'register') {
      const [options] = node.arguments;
      if (options && ts.isObjectLiteralExpression(options)) {
        const name = propertyValue(options, 'name');
        const key = propertyValue(options, 'key');
        if (name && ts.isStringLiteral(name) && name.text === 'conversation.chat.node' &&
            key && ts.isStringLiteral(key) && key.text === 'assistant-step') {
          registrations.push(options);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(parseTypeScript(file, source));
  assert.equal(registrations.length, 1, `${file} 中应恰有一条 conversation.chat.node / assistant-step 注册`);
  const options = registrations[0];
  assert.ok(options.properties.every(property => property.name && !ts.isComputedPropertyName(property.name)),
    `${file} 中的助手行注册包含无法静态读取的字段`);
  const priority = propertyValue(options, 'priority');
  if (!priority) {
    assert.ok(!options.properties.some(property => property.name.getText() === 'priority'),
      `${file} 中的助手行 priority 不是直接赋值`);
    return 0;
  }
  const value = Number(priority.getText());
  assert.ok(Number.isFinite(value), `${file} 中的助手行 priority 不是数值字面量`);
  return value;
}

function hostBlockKinds(source) {
  const kinds = new Set();
  for (const match of source.matchAll(/case '([a-z-]+)':/g)) kinds.add(match[1]);
  return kinds;
}

await test('宿主认的每一种块，计划层都有一支', () => {
  const kinds = [...hostBlockKinds(hostSource)].sort();
  assert.ok(kinds.length >= 4, '没有从宿主源码里认出块种类，检查正则是否还成立');
  for (const kind of kinds) {
    assert.ok(
      ourSource.includes(`kind === '${kind}'`) || ourSource.includes(`case '${kind}'`) || ourSource.includes(`'${kind}'`),
      `宿主有 '${kind}' 这一种块，本插件的计划层里却找不到它——接管渲染会少画或错画这一类`
    );
  }
});

await test('空行守卫仍与宿主逐字等价：只有 tool-call 的行不渲染', () => {
  assert.match(
    hostSource,
    /const hasVisible = streaming\s*\|\| interrupted === true\s*\|\| blocks\.some\(block => block\.kind !== 'tool-call'\)/,
    '宿主的空行守卫变了：本插件的 planAssistantRow 里那条同名守卫要跟着改'
  );
  assert.match(
    ourSource,
    /const hasVisible = streaming \|\| interrupted \|\| blocks\.some\(\(block\) => block\.kind !== 'tool-call'\)/,
    '本插件这边的守卫与宿主不再同形'
  );
});

await test('连续图片成一组：两边的分组写法都在', () => {
  assert.match(
    hostSource,
    /while \(i \+ 1 < blocks\.length\) \{[\s\S]{0,120}next\.kind !== 'image'\) break/,
    '宿主的连续图片分组改了：本插件的 flushImages 分组要跟着改'
  );
  assert.match(
    ourSource,
    /case 'image':[\s\S]{0,200}imageRun\.push\(block\.attachment\)/,
    '本插件这边的连续图片分组与宿主不再同形'
  );
});

await test('两种分组的过滤规则两边一致：response 排除思考、reasoning 只留思考', () => {
  assert.match(hostSource, /groupPart === 'reasoning' && block\.kind !== 'reasoning'\) continue/);
  assert.match(hostSource, /groupPart === 'response' && block\.kind === 'reasoning'\) continue/);
  assert.match(ourSource, /groupPart === 'reasoning' && block\.kind !== 'reasoning'\) continue/);
  assert.match(ourSource, /groupPart === 'response' && block\.kind === 'reasoning'\) continue/);
});

await test('停止标记条件两边一致', () => {
  assert.match(
    hostSource,
    /interrupted && \(groupPart === undefined \|\| groupPart === 'response'[\s\S]{0,120}!blocks\.some\(block => block\.kind !== 'reasoning' && block\.kind !== 'tool-call'\)\)/,
    '宿主的「已停止」条件改了'
  );
  assert.match(
    ourSource,
    /interrupted &&[\s\S]{0,160}!blocks\.some\(\(block\) => block\.kind !== 'reasoning' && block\.kind !== 'tool-call'\)/,
    '本插件这边的「已停止」条件与宿主不再同形'
  );
});

await test('同键助手行注册的插件优先级高于宿主', async () => {
  const pluginFile = 'src/client/index.ts';
  const plugin = answerRowPriority(pluginFile, await readRequiredSource(PLUGIN_ROOT, pluginFile));
  const host = answerRowPriority(HOST_REGISTRATION_FILE, await readRequiredSource(HOST_ROOT, HOST_REGISTRATION_FILE));
  assert.ok(plugin < host, `助手行优先级要求插件数值小于宿主，实际为插件 ${plugin}、宿主 ${host}`);
});

await test('宿主判定「结论步骤」的四条条件仍然成立', async () => {
  const source = parseTypeScript(HOST_ANSWER_FILE, await readRequiredSource(HOST_ROOT, HOST_ANSWER_FILE));
  const answer = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'latestAnswer');
  assert.ok(answer?.body, `宿主 ${HOST_ANSWER_FILE} 找不到 latestAnswer 函数体`);
  const body = answer.body.getText();
  assert.match(
    body,
    /turn\.steps\.at\(-1\)/,
    '宿主不再取本轮最后一个 step：本插件 conclusion.ts 的「最后一步」判断要跟着改'
  );
  assert.match(
    body,
    /isFinalAssistant\(data\)/,
    '宿主不再要求消息已落定（finalNode 存在）：本插件 conclusion.ts 的 status 判断要跟着改'
  );
  assert.match(
    body,
    /hasAssistantReplyContent\(data\.blocks\)/,
    '宿主不再要求有读者看得见的正文：本插件 conclusion.ts 的 hasReplyContent 要跟着改'
  );
  assert.match(
    body,
    /block\.kind === 'tool-call'\) \? null/,
    '宿主不再排除带 tool-call 的 step：本插件 conclusion.ts 的 hasToolCall 要跟着改'
  );
});

console.log(`
宿主渲染一致性：${passed}/${total} 通过`);
process.exit(passed === total ? 0 : 1);
