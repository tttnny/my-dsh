import { GrillingFormRow, GrillingFormTail } from './GrillingForm.jsx';
import css from './GrillingForm.css';
import { NS, en, zh } from './locales.js';

const PACKAGE_ID = '@lynn123411/dsh-grilling-form';
const CSS_TAG = `${PACKAGE_ID}/GrillingForm.css`;

/**
 * @typedef {object} ClientContext
 * @property {(fn: () => unknown, label?: string) => unknown} effect 随插件生命周期回收的副作用。
 * @property {{ register: (namespace: string, dictionaries: { zh: object, en: object }) => unknown }} locale 字典服务。
 * @property {{ inject: (name: string, fn: () => unknown) => unknown, register: (definition: object, component: unknown) => unknown }} slots 槽位服务。
 * @property {{ fork: (input: { sessionId: unknown, atSeq: number, increaseTitle: boolean }) => Promise<unknown>, binding?: (sessionId: unknown) => { eventSource: { subscribe: (fn: () => void) => () => void, getSnapshot: () => unknown } }|undefined }} sessions 会话服务。
 * @property {{ openSession: (childId: unknown) => unknown }} uiWorkspace 把会话打开的服务。
 */

export const inject = ['locale', 'slots', 'sessions', 'uiWorkspace'];

function injectStyles() {
  if (typeof document === 'undefined') return;
  const tag = document.createElement('style');
  tag.dataset.plugin = PACKAGE_ID;
  tag.dataset.pluginCss = CSS_TAG;
  tag.textContent = css;
  document.head.appendChild(tag);
  return () => tag.remove();
}

/**
 * @param {ClientContext} ctx - 客户端根上下文。
 * @returns {void}
 */
export function apply(ctx) {
  ctx.effect(injectStyles, 'dsh-grilling-form: styles');
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-grilling-form: dictionaries');
  ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
    name: 'conversation.chat.turnTail',
    id: PACKAGE_ID,
    locale: NS,
    inject: (/** @type {unknown} */ sessionId) => ({
      eventSource: ctx.sessions.binding?.(sessionId)?.eventSource,
      /** @param {number} seq - 本轮结束位置。
       * @returns {Promise<unknown>} 分叉与打开子会话都完成；失败原样抛给调用方，由它画失败提示。 */
      forkAt: (seq) => ctx.sessions.fork({ sessionId, atSeq: seq, increaseTitle: true })
        .then((/** @type {unknown} */ childId) => { ctx.uiWorkspace.openSession(childId); }),
    }),
  }, GrillingFormTail));
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview',
    key: 'grilling_form',
    locale: NS,
  }, GrillingFormRow));
}
