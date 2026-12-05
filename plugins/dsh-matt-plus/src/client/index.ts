import type { Context } from '@deepseek-ai/cordis';
import { GrillingFormRow, GrillingFormTail } from './GrillingForm.jsx';
import { MattPlusCard } from './Settings.tsx';
import grillingFormCss from './GrillingForm.css';
import settingsCss from './Settings.css';
import { NS, en, zh } from './locales.js';
import type { ConfigForm } from './config-form.ts';
import { TOOL_NAME } from '../form-model.js';

const PACKAGE_ID = '@lynn123411/dsh-matt-plus';
const SETTINGS_NAMESPACE = 'dsh-matt-plus';
const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

const SHEETS: readonly (readonly [string, string])[] = [
  ['GrillingForm.css', grillingFormCss],
  ['Settings.css', settingsCss],
];

interface EventSource {
  subscribe(listener: () => void): () => void;
  getSnapshot(): unknown;
}

interface SlotService {
  inject(name: string, callback: () => unknown): () => void;
  register(options: Record<string, unknown>, component: unknown): () => void;
}

interface ClientServices {
  configForms: {
    get(namespace: string): ConfigForm;
    whileServed(namespaces: readonly string[], register: () => unknown): () => void;
  };
  slots: SlotService;
  locale: {
    register(namespace: string, dictionaries: { zh: object; en: object }): () => void;
  };
  sessions: {
    fork(input: { sessionId: unknown; atSeq: number; increaseTitle: boolean }): Promise<unknown>;
    binding?(sessionId: unknown): { eventSource: EventSource } | undefined;
  };
  uiWorkspace: {
    openSession(childId: unknown): unknown;
  };
}

export const inject = ['locale', 'slots', 'sessions', 'uiWorkspace', 'configForms'];

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const tags = SHEETS.map(([file, css]) => {
    const tag = document.createElement('style');
    tag.dataset.plugin = PACKAGE_ID;
    tag.dataset.pluginCss = `${PACKAGE_ID}/${file}`;
    tag.textContent = css;
    document.head.appendChild(tag);
    return tag;
  });
  return () => { for (const tag of tags) tag.remove(); };
}

export function apply(ctx: Context): void {
  const services = ctx as unknown as ClientServices;
  ctx.effect(injectStyles, 'dsh-matt-plus: styles');
  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-matt-plus: dictionaries');
  ctx.effect(() => services.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
    BUNDLE_CONFIG_SLOT,
    () => services.slots.register({
      name: BUNDLE_CONFIG_SLOT,
      key: PACKAGE_ID,
      locale: NS,
      inject: () => ({ form: services.configForms.get(SETTINGS_NAMESPACE) }),
    }, MattPlusCard),
  )), 'dsh-matt-plus: plugins page config');
  services.slots.inject('conversation.chat.turnTail', () => services.slots.register({
    name: 'conversation.chat.turnTail',
    id: PACKAGE_ID,
    locale: NS,
    inject: (sessionId: unknown) => ({
      eventSource: services.sessions.binding?.(sessionId)?.eventSource,
      forkAt: (seq: number) => services.sessions.fork({ sessionId, atSeq: seq, increaseTitle: true })
        .then((childId) => { services.uiWorkspace.openSession(childId); }),
    }),
  }, GrillingFormTail));
  services.slots.inject('tool.call.toolview', () => services.slots.register({
    name: 'tool.call.toolview',
    key: TOOL_NAME,
    locale: NS,
  }, GrillingFormRow));
}
