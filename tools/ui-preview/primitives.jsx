import { createElement } from 'react';

const classOf = {
  markdown: 'markdown',
  compact: 'compact',
};

export function MarkdownText({ text, variant = 'body' }) {
  const className = variant === 'compact' ? `${classOf.markdown} ${classOf.compact}` : classOf.markdown;
  const paragraphs = text.split(/\n{2,}/);
  return createElement(
    'div',
    { className, 'data-markdown-variant': variant === 'compact' ? 'compact' : undefined },
    paragraphs.map((paragraph, index) => createElement('p', { key: String(index) }, inline(paragraph))),
  );
}

function inline(text) {
  const nodes = [];
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|(https?:\/\/[^\s，。）]+)/g;
  let last = 0;
  let match;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    if (match[1] !== undefined) nodes.push(createElement('code', { key: String(key++) }, match[1]));
    else if (match[2] !== undefined) nodes.push(createElement('strong', { key: String(key++) }, match[2]));
    else nodes.push(createElement('a', { key: String(key++), href: match[3] }, match[3]));
    last = pattern.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function Button({ variant = 'ghost', size = 'md', icon, children, className, ...rest }) {
  return createElement(
    'button',
    { type: 'button', className: `button ${variant} ${size} ${String(className ?? '')}`.trim(), ...rest },
    icon === undefined ? null : createElement('span', { className: 'icon' }, icon),
    children,
  );
}

export function Tag(props) {
  return createElement('span', { className: `tag tag-${String(props.tone ?? 'outline')} ${String(props.className ?? '')}`.trim() }, props.children);
}

export function Pill({ active = false, className, children, onClick, ...rest }) {
  const classes = `pill${onClick === undefined ? '' : ' interactive'}${active === true ? ' active' : ''} ${String(className ?? '')}`.trim();
  if (onClick === undefined) return createElement('span', { className: classes }, children);
  return createElement('button', { type: 'button', className: classes, onClick, ...rest }, children);
}

export function Input({ className, icon, ...rest }) {
  return createElement(
    'span',
    { className: `wrap ${String(className ?? '')}`.trim() },
    icon === undefined ? null : createElement('span', { className: 'icon' }, icon),
    createElement('input', { className: 'input', ...rest }),
  );
}

export function Switch({ checked, onChange, label, disabled }) {
  return createElement(
    'button',
    {
      type: 'button',
      role: 'switch',
      className: 'switch',
      'aria-checked': checked === true,
      'aria-label': label,
      disabled: disabled === true,
      onClick: () => onChange?.(checked !== true),
    },
    createElement('span', { className: 'thumb' }),
  );
}

export function SegmentedControl({ id, value, options, onChange, label }) {
  const index = options.findIndex((option) => option.value === value);
  return createElement(
    'div',
    {
      role: 'tablist',
      'aria-label': label,
      className: 'control',
      style: { '--dsh-segment-count': String(options.length), '--dsh-segment-index': String(index) },
    },
    createElement('span', { key: 'indicator', 'aria-hidden': 'true', className: 'indicator' }),
    options.map((option) => createElement(
      'button',
      {
        key: option.value,
        id: `${id}-${option.value}`,
        type: 'button',
        role: 'tab',
        className: 'tab',
        'aria-selected': option.value === value,
        tabIndex: option.value === value ? 0 : -1,
        onClick: () => { if (option.value !== value) onChange(option.value) },
      },
      option.label,
    )),
  );
}

export function SegmentedTabs({ items, value, onChange, label }) {  return createElement(
    'div',
    { className: 'tabs', role: 'tablist', 'aria-label': label },
    items.map((item) => createElement(
      'button',
      {
        key: item.value,
        type: 'button',
        id: item.id,
        role: 'tab',
        className: 'tab',
        'aria-selected': item.value === value,
        'aria-controls': item.panelId,
        onClick: () => onChange(item.value),
      },
      item.label,
    )),
  );
}

export function Modal({ open, onClose, title, closeLabel, description, children, className }) {
  if (open !== true) return null;
  return createElement(
    'div',
    { className: 'root' },
    createElement('div', { className: 'mask', onClick: onClose }),
    createElement(
      'div',
      { className: `dialog ${String(className ?? '')}`.trim(), role: 'dialog', 'aria-label': title },
      createElement(
        'div',
        { className: 'content' },
        createElement(
          'div',
          { className: 'header' },
          createElement('h2', { className: 'title' }, title),
          createElement('button', { type: 'button', className: 'close', 'aria-label': closeLabel, onClick: onClose }, '×'),
        ),
        description === undefined ? null : createElement('p', { className: 'description' }, description),
        createElement('div', { className: 'body' }, children),
      ),
    ),
  );
}

export function CodeBlock({ code, copyLabel }) {
  return createElement(
    'div',
    { className: 'block plain' },
    createElement('div', { className: 'banner' }, createElement('span', { className: 'infostring' }, copyLabel)),
    createElement('div', { className: 'content' }, createElement('pre', null, createElement('code', null, code))),
  );
}

export function Menu({ anchor, items = [], onSelect, open }) {
  return createElement(
    'span',
    null,
    anchor,
    open === true
      ? createElement(
        'div',
        null,
        items.map((item) => (item.type === 'label'
          ? createElement('div', { key: item.id }, item.text)
          : createElement('button', { key: item.id, type: 'button', onClick: () => onSelect?.(item.id) }, item.label))),
      )
      : null,
  );
}

export function MarkdownDelegateProvider({ children }) {
  return children;
}

export function Tooltip({ children }) {
  return children;
}

export async function writeClipboard(_text) {
  return true;
}

function icon(name) {
  const Icon = ({ size = 16, className }) => createElement(
    'svg',
    { className, width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', 'data-icon': name },
    createElement('circle', { cx: 8, cy: 8, r: 6, stroke: 'currentColor', strokeWidth: 1.2 }),
  );
  return Icon;
}

export const IconQuestionOutlineRegular = icon('question');
export const IconInspectOutlineRegular = icon('inspect');
export const IconDownloadOutlineRegular = icon('download');
export const IconBranchOutlineRegular = icon('branch');
export const IconChevronDownOutlineRegular = ({ size = 14, className }) => createElement(
  'svg',
  { className, width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', 'data-icon': 'chevron-down' },
  createElement('path', { d: 'M4 6.5 8 10.5 12 6.5', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round' }),
);
export const IconCheckOutlineRegular = ({ size = 16 }) => createElement(
  'svg',
  { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', 'data-icon': 'check' },
  createElement('path', { d: 'M3.5 8.5 6.5 11.5 12.5 4.5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
);
export const IconSearchOutlineRegular = ({ size = 14 }) => createElement(
  'svg',
  { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true', 'data-icon': 'search' },
  createElement('circle', { cx: 7, cy: 7, r: 4.5, stroke: 'currentColor', strokeWidth: 1.3 }),
  createElement('path', { d: 'M10.5 10.5 14 14', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' }),
);

export function ShortcutKeys({ keys = [] }) {
  return createElement(
    'span',
    { className: 'shortcutKeys' },
    keys.map((key) => createElement('kbd', { key, className: 'key' }, key)),
  );
}

export function rankByName(items) {
  return items;
}

export function TextShimmer({ children, className }) {
  return createElement('span', { className }, children);
}
