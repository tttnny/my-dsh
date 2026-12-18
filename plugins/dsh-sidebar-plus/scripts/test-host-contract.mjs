import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pluginRead = (path) => readFileSync(join(root, path), 'utf8');

function packageDir(name) {
  const local = join(root, 'node_modules', '@deepseek-ai', name);
  if (existsSync(join(local, 'src'))) return local;
  if (process.env.DSH_INSTALL_DIR) {
    const pnpm = resolve(process.env.DSH_INSTALL_DIR, '../../../..');
    if (existsSync(pnpm)) {
      const entry = readdirSync(pnpm).find(item => item.startsWith(`@deepseek-ai+${name}@`));
      if (entry !== undefined) {
        const installed = join(pnpm, entry, 'node_modules', '@deepseek-ai', name);
        if (existsSync(join(installed, 'src'))) return installed;
      }
    }
  }
  const checkout = process.env.DSH_SOURCE ? resolve(process.env.DSH_SOURCE) : resolve(root, '../../../github/deepseek-harness');
  const folder = {
    'dsh-client-ui-layout': 'ui-layout',
    'dsh-client-ui-primitives': 'ui-primitives',
    'dsh-client-ui-slots': 'ui-slots',
    'dsh-client-ui-sidebar': 'ui-sidebar',
    'dsh-client-ui-workspace': 'ui-workspace',
  }[name];
  if (folder !== undefined) {
    const source = join(checkout, 'packages', 'client', folder);
    if (existsSync(join(source, 'src'))) return source;
  }
  return undefined;
}

function hostRead(packageName, path) {
  const dir = packageDir(packageName);
  if (dir === undefined) return undefined;
  const file = join(dir, 'src', 'client', path);
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

const layout = hostRead('dsh-client-ui-layout', 'index.ts');
const frame = hostRead('dsh-client-ui-layout', 'AppFrame.tsx');
const layoutService = hostRead('dsh-client-ui-layout', 'service.ts');
const slots = hostRead('dsh-client-ui-slots', 'index.ts');
const tooltip = hostRead('dsh-client-ui-primitives', 'Tooltip.tsx');
const switchControl = hostRead('dsh-client-ui-primitives', 'Switch.tsx');
const sidebar = hostRead('dsh-client-ui-sidebar', 'SidebarRoot.tsx');
const leading = hostRead('dsh-client-ui-sidebar', 'HeaderLeadingControls.tsx');
const browser = hostRead('dsh-client-ui-workspace', 'rows/WorkspaceBrowser.tsx');
const rows = hostRead('dsh-client-ui-workspace', 'rows/Rows.tsx');
const rowsCss = hostRead('dsh-client-ui-workspace', 'rows/Rows.module.css');

const mock = (label, fn) => {
  fn();
  console.log(`  ok   ${label}`);
};

const missingTokens = (corpus, tokens) => tokens.filter(token => !corpus.includes(token));
assert.deepEqual(missingTokens('data-sidebar-toggle', ['data-sidebar-toggle', 'data-sidebar-opener']), ['data-sidebar-opener'], 'missing-token probe detects a host anchor change');

const pluginFiles = [
  'src/client/index.ts', 'src/client/preview.ts', 'src/client/sidebar-preference.ts',
  'src/client/workspace-activity.ts', 'src/client/preview.css', 'src/client/activity.css',
];
const pluginText = pluginFiles.map(pluginRead).join('\n');
const usedAnchors = [...new Set([...pluginText.matchAll(/\b(data-(?:sidebar|shell)-[a-z-]+|data-row-key)\b/g)].map(match => match[1]))].sort();
const expectedAnchors = [
  'data-row-key', 'data-shell-overlay', 'data-sidebar-collapsed', 'data-sidebar-drawer',
  'data-sidebar-list-area', 'data-sidebar-opener', 'data-sidebar-toggle',
];
assert.deepEqual(usedAnchors, expectedAnchors, 'plugin host anchors are the reviewed rc.2 selector set');

const hostCorpus = [sidebar, leading, frame, browser, rows].filter(text => text !== undefined).join('\n');
if ([sidebar, leading, frame, browser, rows].some(text => text === undefined)) {
  console.log('  skip 找不到宿主客户端源码（设置 DSH_SOURCE 或 DSH_INSTALL_DIR），跳过宿主锚点契约检查');
} else {
  mock('宿主源码包含插件依赖的所有侧栏 DOM 锚点', () => {
    assert.deepEqual(missingTokens(hostCorpus, usedAnchors), [], 'plugin anchors stay in sync with host source extraction');
  });
}

if (layout !== undefined && frame !== undefined) {
  mock('sidebar 槽位在 rc.2 仍是 single，预览包装只面对一个条目', () => {
    assert.match(layout, /['"]sidebar['"]\s*:\s*\{\s*kind:\s*'single';/);
  });
  mock('AppFrame 的根节点同时带 collapsed/drawer，overlay 是它内部的浮层', () => {
    assert.match(frame, /data-sidebar-collapsed=\{sidebarCollapsed \|\| undefined\}/);
    assert.match(frame, /data-sidebar-drawer=\{drawer \|\| undefined\}/);
    assert.match(frame, /renderSlot\('sidebar',/);
    assert.match(frame, /<div className=\{css\.overlayLayer\} data-shell-overlay>/);
    assert.ok(frame.indexOf('data-sidebar-collapsed') < frame.indexOf('data-shell-overlay'));
    assert.match(frame, /gridTemplateColumns:/, 'frame is the grid whose column width the preview overrides');
  });
  if (layoutService !== undefined) {
    mock('布局服务的 toggleSidebar 仍是插件调用的入口', () => {
      assert.match(layoutService, /toggleSidebar\(\): void/);
    });
  }
}

if (slots !== undefined) {
  mock('slot 服务的 entries/subscribe/register 与可写 StoredEntry.component 形状仍在', () => {
    assert.match(slots, /entries\(key: string\): readonly StoredEntry\[\]/);
    assert.match(slots, /subscribe\(key: string, fn: \(\) => void\): \(\) => void/);
    assert.match(slots, /register\(options: ErasedOptions, component: unknown\): \(\) => void/);
    assert.match(slots, /export interface StoredEntry \{\s*component: unknown/);
    assert.match(slots, /const entry: StoredEntry = \{\s*component,/);
    assert.doesNotMatch(slots, /Object\.freeze\(entry\)/);
  });
}

if (sidebar !== undefined && leading !== undefined) {
  mock('侧栏 toggle/opener 按钮与 railMark + svg 的相邻结构和插件选择器一致', () => {
    assert.match(sidebar, /<button\s+data-sidebar-toggle\s/);
    assert.match(sidebar, /<span className=\{css\.railMark\} aria-hidden="true">[\s\S]*?<\/span>[\s\S]{0,240}<IconPanelLeftOutlineRegular/);
    assert.match(leading, /<button\s+data-sidebar-opener\s/);
    assert.match(leading, /<Tooltip/);
  });
}

if (tooltip !== undefined) {
  mock('宿主 Tooltip 通过 onPointerLeave 取消计时并撤回气泡，且支持 portal（单一 JS 收敛路径）', () => {
    assert.match(tooltip, /role="tooltip"/);
    assert.match(tooltip, /onPointerLeave: \(e\) => \{[\s\S]*?triggers\.current\.hover = false[\s\S]*?cancelShow\(\)[\s\S]*?if \(!pinned\) withdraw\(\)/);
    assert.match(tooltip, /\{portal \? \(content !== false && createPortal\(content, document\.body\)\) : content\}/);
    if (sidebar !== undefined) assert.match(sidebar, /portal=\{drawer\}/, 'drawer toggle portals its host tooltip outside the CSS sibling selector');
    const previewTs = pluginRead('src/client/preview.ts');
    assert.match(previewTs, /dismissHostTooltip/);
    assert.match(previewTs, /new view\.PointerEvent\('pointerout'/);
    assert.doesNotMatch(pluginRead('src/client/preview.css'), /role=['"]tooltip['"]/, 'no duplicate CSS tooltip-hide mechanism');
  });
}

if (switchControl !== undefined) {
  mock('宿主 Switch 契约与设置页使用的受控 props 一致，手写 switch 已删除', () => {
    assert.match(switchControl, /role="switch"/);
    assert.match(switchControl, /aria-checked=\{checked\}/);
    assert.match(switchControl, /aria-label=\{label\}/);
    assert.match(switchControl, /aria-describedby=\{describedBy\}/);
    assert.match(switchControl, /onChange: \(next: boolean\) => void/);
    assert.match(switchControl, /describedBy\?: string/);
    const settings = pluginRead('src/client/settings.tsx');
    assert.match(settings, /<ConfigSwitch/);
    assert.match(pluginRead('../../tools/ui/config-page.tsx'), /import \{ Button, Switch \} from '@deepseek-ai\/dsh-client-ui-primitives'/);
    assert.doesNotMatch(settings, /role="switch"/);
    assert.doesNotMatch(pluginRead('src/client/settings.css'), /\.dsh-sbp-switch\b/);
  });
}

if (rows !== undefined && browser !== undefined && rowsCss !== undefined) {
  mock('工作区列表/行锚点、aria-expanded 与 flex 行尾动作结构仍在（圆点避让依据）', () => {
    assert.match(browser, /data-sidebar-list-area=""/);
    assert.match(rows, /data-row-key=\{`workspace:\$\{group\.key\}`\}/);
    assert.match(rows, /aria-expanded=\{row\.expanded\}/);
    assert.match(rows, /<span className=\{css\.rowActions\}>/);
    assert.match(rows, /renderFactorySlot\('contextMenu\.button'/);
    assert.match(rowsCss, /\.projectRow,\s*\.sessionRow\s*\{[\s\S]*?display:\s*flex;[\s\S]*?box-sizing:\s*border-box;[\s\S]*?padding:\s*0 8px;/);
    assert.match(rowsCss, /\.rowActions\s*\{[\s\S]*?flex:\s*none;[\s\S]*?display:\s*none;/);
    assert.match(rowsCss, /\.projectRow:hover \.rowActions,\s*\.searchResultRow:hover \.rowActions\s*\{\s*display:\s*inline-flex;/);
  });
}

console.log('sidebar-plus: host source contract passed');
