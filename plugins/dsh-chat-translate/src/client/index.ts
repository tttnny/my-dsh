import { setupSettingsUi } from './settings/ui.tsx';
import { settingsStore } from './settings/store.ts';
import { setupComposerToggle } from './composer/dock-toggle.tsx';
import { AssistantStepView } from './chat/assistant-step.tsx';
import { chatPresentation } from './chat/presentation.ts';
import { chatTranslate } from './chat/translate-store.ts';
import { mountAssistantStyles } from './chat/styles.ts';
import { translationConfigKey } from '../translation-config.ts';
import { bindRowCopy } from './locales.ts';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';

export const name = 'dsh-chat-translate';

export const inject = ['slots', 'configForms', 'remote', 'remote.credentials', 'locale'];

interface FileMentionsService {
  forClosing(owner: unknown, sessionId: string): unknown;
}

interface ClientContext {
  effect(factory: () => void | (() => void), label?: string): void;
  inject(deps: readonly string[], callback: (scope: ClientContext) => void): unknown;
  slots?: {
    inject(name: string, register: () => unknown): () => void;
    register(options: Record<string, unknown>, component: unknown): () => void;
  };
  configForms?: { get(namespace: string): any };
  locale?: any;
  remote?: { credentials?: any };
  chatFileMentions?: FileMentionsService;
}

export function apply(ctx: ClientContext): void {
  ctx.effect(mountAssistantStyles, 'dsh-chat-translate: assistant styles');

  let fileMentions: FileMentionsService | undefined;
  ctx.inject(['chatFileMentions'], (scope) => {
    const service = scope.chatFileMentions;
    fileMentions = service;
    scope.effect(
      () => () => {
        if (fileMentions === service) fileMentions = undefined;
      },
      'dsh-chat-translate: file mentions'
    );
  });

  ctx.effect(() => {
    const slots = ctx.slots;
    if (!slots || typeof slots.inject !== 'function') return () => {};
    return slots.inject('conversation.chat.node', () =>
      slots.register(
        {
          name: 'conversation.chat.node',
          key: 'assistant-step',
          locale: 'chat',
          priority: -1,
          inject: (sessionId: string) => ({
            sessionId,
            hooks: { presentation: chatPresentation },
            fileMentions: (owner: unknown) => fileMentions?.forClosing(owner, sessionId),
          }),
        },
        AssistantStepView
      )
    );
  }, 'dsh-chat-translate: assistant step takeover');

  ctx.effect(() => {
    let form: unknown = null;
    try {
      form = ctx.configForms?.get('ui-chat') ?? null;
    } catch {
      form = null;
    }
    chatPresentation.attach(form as Parameters<typeof chatPresentation.attach>[0]);
    return () => chatPresentation.detach();
  }, 'dsh-chat-translate: chat presentation source');

  ctx.effect(() => setupSettingsUi(ctx), 'dsh-chat-translate: plugins page config');

  ctx.effect(() => setupComposerToggle(ctx), 'dsh-chat-translate: composer dock toggle');

  ctx.effect(() => {
    const initial = settingsStore.getState().committed;
    let currentKey = translationConfigKey(initial);
    let configured = initial.aiConfigured;
    const unsubscribe = settingsStore.subscribe(() => {
      const next = settingsStore.getState().committed;
      const nextKey = translationConfigKey(next);
      if (nextKey === currentKey && next.aiConfigured === configured) return;
      currentKey = nextKey;
      configured = next.aiConfigured;
      chatTranslate.dropTranslations();
    });
    return () => {
      unsubscribe();
      chatTranslate.reset();
    };
  }, 'dsh-chat-translate: cache generation');

  bindRowCopy(ctx.locale);
}

export { AssistantStepView } from './chat/assistant-step.tsx';
export { planAssistantRow } from './chat/row-plan.ts';
export { chatTranslate, createTranslateStore } from './chat/translate-store.ts';
export { chatPresentation, createChatPresentation, policyForMode } from './chat/presentation.ts';
export { setupSettingsUi } from './settings/ui.tsx';
export { setupComposerToggle, ComposerTranslateToggle } from './composer/dock-toggle.tsx';
export { settingsStore } from './settings/store.ts';
