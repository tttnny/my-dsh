import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);

const primitives = {
  Button: () => null,
  DisclosureRow: (props) => props.children,
  IconChevronDownOutlineRegular: () => null,
  IconInfoOutlineRegular: () => null,
  Input: () => null,
  MarkdownDelegateProvider: (props) => props.children,
  MarkdownText: (props) => props.text,
  Pill: () => null,
  Switch: () => null,
  TextShimmer: (props) => props.children,
  Tooltip: (props) => props.children,
};

export async function loadClientBundle(root) {
  let exported;
  const requires = [];
  globalThis.window = {
    __ModuleLoader__: {
      load: ({ id, factory }) => {
        requires.push(id);
        exported = factory((spec) => {
          if (spec === 'react') return require('react');
          if (spec === 'react/jsx-runtime') return require('react/jsx-runtime');
          if (spec === 'react-dom') return require('react-dom');
          if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitives;
          throw new Error('module table miss: ' + spec);
        });
      },
    },
  };
  await import(join(root, 'lib/client.js') + '?bundle=' + Date.now());
  return { exported, requires };
}

export function syncedConfig(read = () => undefined, subscribe = () => () => {}) {
  return Object.fromEntries(
    ['collapsible', 'summaryOnly', 'summaryRender', 'bodyExpandedByDefault', 'showTime']
      .map(field => {
        const get = () => read(field);
        return [field, { get, getSnapshot: get, subscribe }];
      }),
  );
}
