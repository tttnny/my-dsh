
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FEATURE_ATTRIBUTES, INLINE_STROKE_ATTRIBUTE, INLINE_TINT_ATTRIBUTE, PROJECTED_ATTRIBUTES, ROOT_ATTRIBUTE,
} from '../src/client/settings.ts';
import { flattenRules } from './css-rules.mjs';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    throw error;
  }
}

const sheets = Object.fromEntries(
  ['tokens.css', 'markdown.css', 'header.css'].map((file) => [
    file,
    readFileSync(join(root, 'src/client/styles', file), 'utf8'),
  ]),
);

function attributeNames(css) {
  const names = new Set();
  for (const match of css.matchAll(/\[(data-[a-z-]+|aria-[a-z-]+)/g)) names.add(match[1]);
  return names;
}

function strip(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function ungatedRules(css) {
  const offenders = [];
  for (const { selector } of flattenRules(css)) {
    const live = "html[data-native-plus='on']";
    const preview = /^:is\((html\[data-native-plus='on'\](\[data-np-[a-z-]+\]) \[data-chat-flow-kind='assistant-step'\]:not\(\[data-chat-group-part='reasoning'\]\)), \.dsh-np-preview\[data-native-plus='on'\]\2\)/;
    if (!selector.startsWith(live) && !preview.test(selector)) offenders.push(selector);
  }
  return offenders;
}

const hostAttributes = new Set(
  Object.values(sheets).flatMap((css) => [...attributeNames(css)]),
);

test('样式表里没有 CSS Modules 的哈希类名（一出现就说明抄了宿主内部实现）', () => {
  for (const [file, css] of Object.entries(sheets)) {
    const hashed = [...strip(css).matchAll(/\.(_?[A-Za-z0-9-]{5,}_[A-Za-z0-9]+)/g)].map((match) => match[1]);
    assert.deepEqual(hashed, [], file + ' 里出现了哈希类名：' + hashed.join('、'));
  }
});

test('每一层都挂在根属性下面（关掉就整段不匹配）', () => {
  const offenders = [];
  for (const [file, css] of Object.entries(sheets)) {
    for (const selector of ungatedRules(css)) offenders.push(file + ': ' + selector.slice(0, 60));
  }
  assert.deepEqual(offenders, [], '这些规则没挂在根属性下：' + offenders.join(' | '));
});

test('规则遍历器抓得住漏挂根属性的规则，也认得关键帧（否则上一条是空转）', () => {
  assert.deepEqual(ungatedRules("[data-y] { color: red; }"), ['[data-y]']);
  assert.deepEqual(ungatedRules('@keyframes k { 0%, 100% { opacity: 0.4; } }'), []);
  assert.deepEqual(ungatedRules("html[data-native-plus='on'] { & [data-y] { color: red; } }"), []);
  assert.deepEqual(ungatedRules("[data-y] { & div { color: red; } }"), ['[data-y] div']);
  assert.deepEqual(ungatedRules("[data-y] { color: blue; & div { color: red; } }"), ['[data-y]', '[data-y] div']);
  assert.deepEqual(ungatedRules("html[data-native-plus='on'] { @media (forced-colors: active) { & [data-y] { border: 1px solid CanvasText; } } }"), []);
});

function proseScopeOffenders(css) {
  const offenders = [];
  for (const { selector } of flattenRules(css)) {
    if (!selector.includes("data-chat-flow-kind='assistant-step'")) continue;
    if (!selector.includes(":not([data-chat-group-part='reasoning'])") || !/\[data-np-[a-z-]+\]/.test(selector)) {
      offenders.push(selector.slice(0, 80));
    }
  }
  return offenders;
}

test('markdown.css 中所有助手正文规则都同时带功能属性门控并排除 reasoning', () => {
  assert.deepEqual(proseScopeOffenders(sheets['markdown.css']), []);
  assert.equal(proseScopeOffenders("html[data-native-plus='on'][data-np-x] [data-chat-flow-kind='assistant-step'] p { color: red; }").length, 1);
  assert.equal(proseScopeOffenders("html[data-native-plus='on'] [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']) p { color: red; }").length, 1);
});

test('样式表里不写颜色，只引用 --np-* 或 --dsw-* 令牌', () => {
  const offenders = [];
  for (const file of Object.keys(sheets)) {
    for (const match of strip(sheets[file]).matchAll(/(color|background(-color)?|border(-[a-z]+)?-color)\s*:\s*([^;]+);/g)) {
      const value = match[4].trim();
      if (/^(none|inherit|transparent|currentColor)$/i.test(value)) continue;
      if (/hsla?\(|rgba?\(|#[0-9a-fA-F]{3,8}/.test(value) && !value.includes('var(--')) offenders.push(file + ': ' + value.slice(0, 60));
    }
  }
  assert.deepEqual(offenders, [], '这些颜色是写死的：' + offenders.join(' | '));
});

test('样式表用的 data-np-* 属性与投影表一一对应', () => {
  const used = [...new Set(Object.values(sheets).flatMap((css) => [...attributeNames(css)]))]
    .filter((name) => name.startsWith('data-np-')).sort();
  const projected = [...new Set([
    ROOT_ATTRIBUTE, ...Object.values(FEATURE_ATTRIBUTES), INLINE_TINT_ATTRIBUTE, INLINE_STROKE_ATTRIBUTE,
  ])].filter((name) => name.startsWith('data-np-')).sort();
  assert.deepEqual(used, projected);
});

test('外形层只用宿主的圆角变量，没有字面 px', () => {
  const offenders = [];
  for (const [file, css] of Object.entries(sheets)) {
    for (const match of strip(css).matchAll(/border(?:-[a-z]+)?-radius:\s*([^;]+);/g)) {
      const value = match[1].trim();
      if (value.startsWith('var(--dsw-radius-')) continue;
      if (value === '0' || value === '0px' || value === 'inherit') continue;
      if (/^(50%|100%|999px)$/.test(value)) continue;
      offenders.push(file + ': ' + value);
    }
  }
  assert.deepEqual(offenders, [], '圆角写了字面值：' + offenders.join('、'));
});

test('引用卡片不覆写引用内标题的字号、字重与边距', () => {
  const offenders = flattenRules(sheets['markdown.css'])
    .filter((rule) => rule.selector.includes('blockquote') && /(?:^|[^a-z-])h[1-6](?:[^a-z0-9-]|$)/.test(rule.selector))
    .filter((rule) => /\b(?:font-size|font-weight|margin(?:-[a-z]+)?)\s*:/.test(rule.body))
    .map((rule) => rule.selector);
  assert.deepEqual(offenders, [], '引用卡片不应改引用内标题的字号、字重或边距：' + offenders.join(' | '));
});

test('拍平头部的规则自己保留宿主窗口让位（macOS 侧边栏收起时标题不压红绿灯）', () => {
  const rule = /header:has\(> \[data-slot='conversation\.session\.header'\] > div > \[data-conversation-tabs\]\) \{[^}]*\}/.exec(strip(sheets['header.css']));
  assert.ok(rule, 'header.css 里找不到拍平头部的规则');
  assert.match(
    rule[0],
    /padding-inline-start:[^;]*var\(--dsh-frame-leading-clearance/,
    '拍平头部的规则没有按 --dsh-frame-leading-clearance 让位：标题行被 display: contents 拍平后，宿主的让位内边距失效，标题会压在红绿灯和展开侧边栏按钮下面',
  );
});

test('单行重排只在实测会话列容器够宽时应用', () => {
  const css = strip(sheets['header.css']);
  const gate = /@container native-plus-conversation \(min-width: (\d+)px\)\s*\{/.exec(css);
  assert.ok(gate && Number(gate[1]) >= 420, '窄会话列应回落到宿主布局');
  const setup = css.slice(0, gate.index).trim();
  assert.match(setup, /^html[^{}]*\[data-phase\]:has\(> \[data-slot='conversation\.header'\] > header \[data-conversation-tabs\]\)\s*\{\s*container: native-plus-conversation \/ inline-size;\s*\}/);
  assert.doesNotMatch(setup, /\b(?:display|order|flex(?:-[\w-]+)?)\s*:/, '宽度门控之外只应用交互样式');
  const wide = css.slice(gate.index + gate[0].length).trim();
  assert.match(wide, /display: contents/);
  assert.match(wide, /^(?:\s*[^{}]+\{[^{}]*\})+\s*\}$/, '全部重排规则都必须在宽容器门控内');
});

test('表格撑满卡片外框，宿主宽表格收回列宽并保住卡内横向滚动', () => {
  const rules = flattenRules(sheets['markdown.css']);
  const bodyOf = (suffix) => rules.filter((rule) => rule.selector.endsWith(suffix)).map((rule) => rule.body).join('\n');
  assert.match(bodyOf(':where(table)'), /width:\s*100%;[\s\S]*max-width:\s*none;/, '表格规则没有把表格撑满外框：宿主四列以上表格用自然宽度，卡片底色会空出一截');
  assert.match(bodyOf(':where(.md-table-wide > table)'), /min-width:\s*max-content;/, '宽表格没有 min-width: max-content：撑满会把超宽表格压扁，横向滚动失效');
  assert.match(bodyOf(':where(.md-table-wide)'), /width:\s*100%;[\s\S]*max-width:\s*100%;/, '宽表格外层没有收回列宽：宿主会把外层拉出正文列，卡片溢出页面版心');
});

test('文档里写死的数字与实际一致', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const schema = readFileSync(join(root, 'src/client/schema.ts'), 'utf8');
  const index = readFileSync(join(root, 'src/client/index.ts'), 'utf8');

  const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  const forms = (n) => [String(n), ...(n === 2 ? ['二', '两'] : [CN[n]]), CN[n]].filter((x) => x !== undefined);
  const compact = (text) => text.replace(/\s+/g, '');
  const says = (text, n, unit) => forms(n).some((x) => compact(text).includes(x + unit));

  const fields = (schema.match(/^\s*\{ key: '/gm) ?? []).length;
  const sheetsCount = (index.match(/^\s*\['[a-z]+\.css',/gm) ?? []).length;

  assert.ok(says(readme, fields, '个字段'), 'README 里的字段数不是 ' + fields);
  assert.ok(says(readme, sheetsCount, '张样式表'), 'README 里的样式表数不是 ' + sheetsCount);

  const fieldTableMatch = /\|\s*字段\s*\|\s*范围\s*\|\s*默认\s*\|\s*说明\s*\|\n\|[^\n]+\n((?:\|[^\n]+\n?)+)/.exec(readme);
  assert.ok(fieldTableMatch, 'README 缺少「| 字段 | 范围 | 默认 | 说明 |」配置表');
  const fieldRows = fieldTableMatch[1].trim().split('\n').filter((line) => line.startsWith('|'));
  assert.equal(fieldRows.length, fields, `README 配置表行数（${fieldRows.length}）与 schema 字段数（${fields}）不一致`);

  const attrTableMatch = /\|\s*名字\s*\|\s*作用\s*\|\n\|[^\n]+\n((?:\|[^\n]+\n?)+)/.exec(readme);
  assert.ok(attrTableMatch, 'README 缺少「| 名字 | 作用 |」投影属性表');
  for (const attr of PROJECTED_ATTRIBUTES) {
    assert.ok(attrTableMatch[1].includes('`' + attr + '`'), `README 投影属性表缺少 ${attr}`);
  }
});

test('排版承诺只写一次，其余段落只留链接', () => {
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const count = readme.split('行高、段落间距').length - 1;
  assert.equal(count, 1, 'README 的排版承诺应只在「排版与颜色约定」表出现一次，实际 ' + count + ' 次');
  assert.ok(readme.includes('### 排版与颜色约定'), 'README 缺少「排版与颜色约定」一节');
  assert.ok(!readme.includes('字号、字重、间距和符号形态保持宿主原样'), 'README 还留着已合并的旧承诺措辞');
});

function hostClientRoots(source) {
  const checkout = join(source, 'packages/client');
  if (existsSync(checkout)) return [checkout];
  const installed = join(source, 'node_modules/.pnpm/node_modules/@deepseek-ai');
  if (existsSync(join(installed, 'dsh-client-ui-conversation/src'))) {
    return readdirSync(installed).filter(name => name.startsWith('dsh-client-'))
      .map(name => join(installed, name, 'src')).filter(existsSync);
  }
  return [];
}

function hostVersion() {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const match = /(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(pkg.engines?.dsh ?? '');
  assert.ok(match, 'package.json 的 engines.dsh 没有版本号：' + pkg.engines?.dsh);
  return match[1];
}

function walkHostFiles(roots) {
  const files = [];
  for (const dir of roots) {
    const stack = [dir];
    while (stack.length > 0) {
      const current = stack.pop();
      for (const entry of readdirSync(current)) {
        const path = join(current, entry);
        const stat = statSync(path);
        if (stat.isDirectory()) {
          if (entry === 'node_modules' || entry === 'lib' || entry === 'tests') continue;
          stack.push(path);
          continue;
        }
        if (!/\.(ts|tsx|css)$/.test(entry)) continue;
        files.push({ path, text: readFileSync(path, 'utf8') });
      }
    }
  }
  return files;
}

function findHostSource() {
  const explicit = process.argv.slice(2).find((arg) => arg.startsWith('--source='))?.slice('--source='.length);
  const requested = explicit ?? process.env.DSH_SOURCE;
  if (requested) {
    const roots = hostClientRoots(resolve(requested));
    assert.ok(roots.length, `指定路径缺少宿主客户端源码：${requested}`);
    console.log('  宿主源码：DSH_SOURCE ' + resolve(requested) + '（调试源码，未钉版本）');
    return { files: walkHostFiles(roots) };
  }
  const ref = 'dsh-v' + hostVersion();
  const candidates = [
    resolve(root, '../../../github/deepseek-harness'),
    resolve(root, '../../../deepseek-harness'),
  ];
  for (const repo of candidates) {
    if (!existsSync(join(repo, '.git'))) continue;
    try {
      execFileSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { stdio: 'ignore' });
    } catch { continue; }
    console.log(`  宿主源码：${repo} @ ${ref}`);
    return { repo, ref };
  }
  assert.fail(`找不到 ${ref} 的宿主源码（相邻 deepseek-harness checkout），用 --source=<path> 指定调试源码`);
}

const hostSource = findHostSource();

if (hostSource.ref !== undefined) {
  test('锚点默认钉在 package.json engines.dsh 的 tag 上', () => {
    assert.equal(hostSource.ref, 'dsh-v' + hostVersion());
    assert.match(hostSource.ref, /^dsh-v\d+\.\d+\.\d+/);
  });
}

function hostFile(needle) {
  if (hostSource.files !== undefined) {
    return hostSource.files.find((file) => file.text.includes(needle))?.path;
  }
  try {
    const output = execFileSync('git', ['-C', hostSource.repo, 'grep', '-l', '-F', '-e', needle, hostSource.ref, '--', 'packages/client'], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
    const line = output.split('\n').find(Boolean);
    return line === undefined ? undefined : line.slice(hostSource.ref.length + 1);
  } catch (error) {
    if (error.status === 1) return undefined;
    throw error;
  }
}

function hostText(path) {
  if (hostSource.files !== undefined) return hostSource.files.find((file) => file.path === path)?.text;
  return execFileSync('git', ['-C', hostSource.repo, 'show', `${hostSource.ref}:${path}`], { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
}


{
  const anchors = new Set(
    [...hostAttributes].filter((name) => !name.startsWith('data-native-plus') && !name.startsWith('data-np-')),
  );
  for (const anchor of [...anchors].sort()) {
    test('宿主还在发 ' + anchor, () => {
      const hit = hostFile(anchor);
      assert.notEqual(hit, undefined, '宿主源码里再也找不到 ' + anchor + '——这条锚点已失效，样式会静默不生效');
    });
  }

  test('表格仍被一层 div 直接包住（表格卡片外框挂在这层 div 上）', () => {
    const hit = hostFile('function renderTable');
    assert.notEqual(hit, undefined, '宿主源码里找不到 renderTable，表格结构已变');
    const text = hostText(hit);
    const start = text.indexOf('function renderTable');
    const end = text.indexOf('function renderTableRow');
    assert.ok(end > start, 'renderTable 与 renderTableRow 的关系变了');
    assert.match(text.slice(start, end), /<div[\s\S]*?<table>/, '表格外面不再包一层 div，表格卡片外框会失效');
  });

  test('宿主仍发 md-table-wide 与 md-code-block 钩子', () => {
    for (const hook of ['md-table-wide', 'md-code-block']) {
      const hit = hostFile(hook);
      assert.notEqual(hit, undefined, '宿主源码里再也找不到 ' + hook + '——挂在它上面的样式会静默失效');
    }
  });

  test('会话根直接承载头部，标题和溢出标签仍在独立的行中', () => {
    const panel = hostText(hostFile('function ConversationMainPanel('));
    const header = hostText(hostFile('function ConversationHeader('));
    const session = hostText(hostFile('function ConversationSessionHeader('));
    assert.match(panel, /data-phase=\{phase\}>\s*\{renderSlot\('conversation\.header'/);
    assert.match(header, /<header[^\n]+\n\s*<div[^\n]+data-conversation-header-leading[^\n]*>[\s\S]+renderSlot\('conversation\.session\.header'/);
    assert.match(session, /<>\s*<div className=\{css\.titleRow\}>\s*\{!hideChrome[\s\S]+<div className=\{css\.headerCorner\} data-conversation-header-corner="">[\s\S]+?\n\s*<\/div>\s*<\/div>\s*\{showTabs[\s\S]+?<div ref=\{tabRow\} className=\{css\.tabs\}>\s*<div[^\n]+data-conversation-tabs=/);
    assert.match(session, /observer\.observe\(row, \{ box: 'border-box' \}\)/);
    const slots = hostText(hostFile('data-plugin={rootModule} data-slot={slotKey}'));
    assert.match(slots, /<Anchor data-plugin=\{rootModule\} data-slot=\{slotKey\} style=\{ANCHOR_STYLE\}>\{content\}<\/Anchor>/);
  });
}

console.log(passed + '/' + total + ' passed');
