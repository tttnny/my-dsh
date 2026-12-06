
const STYLE_TAG_ID = '@lynn123411/dsh-chat-translate/chat-assistant.css';

export const ASSISTANT_CSS = [
  '.dsh-ct-root{display:flex;flex-direction:column;font-size:var(--dsh-content-font-size,14px);line-height:calc(24px + var(--dsh-content-font-delta,0px));color:var(--dsw-alias-label-primary)}',
  '.dsh-ct-body{display:flex;flex-direction:column;gap:16px}',
  '.dsh-ct-body>[data-turn-process-inline][hidden]{margin-bottom:-16px}',
  '.dsh-ct-body .md-table-wide{--dsh-table-spare:max(0px, calc((100cqw - var(--dsh-chat-content-width)) / 2));--dsh-table-lead:calc(var(--dsh-table-spare) + min(var(--dsh-chat-content-width), 100cqw) - 100%);box-sizing:border-box;width:calc(100% + var(--dsh-table-lead) + var(--dsh-table-spare));max-width:none;margin-left:calc(-1 * var(--dsh-table-lead));padding-left:var(--dsh-table-lead)}',
  '.dsh-ct-body .md-table-wide>table{z-index:1;position:relative}',
  '.dsh-ct-stopped{border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary);align-self:flex-start;padding:0 6px;font-size:11px;line-height:18px}',
  '.dsh-ct-prose{position:relative}',
  '.dsh-ct-hotspot{position:absolute;left:-10px;top:0;bottom:0;width:10px;margin:0;padding:0;border:0;background:0 0;cursor:pointer;z-index:2;-webkit-appearance:none;appearance:none}',
  '.dsh-ct-hotspot:focus-visible{outline:none}',
  '.dsh-ct-hint{position:fixed;z-index:1100;width:max-content;max-width:50vw;margin:0;padding:3px 7px;border:0;border-radius:var(--dsw-radius-sm);background:var(--dsw-alias-tooltip-bg);color:var(--dsw-static-neutral-bluish-00);font-size:13px;line-height:20px;white-space:pre-line;overflow-wrap:break-word;pointer-events:none;visibility:hidden;transform:translateY(-50%)}',
  '.dsh-ct-hint[data-side=left]{transform:translate(-100%,-50%)}',
  '.dsh-ct-hint[data-visible]{visibility:visible;animation:150ms var(--ds-ease-in-out) dsh-ct-hint-in}',
  '@keyframes dsh-ct-hint-in{from{opacity:0}}',
  '@media (prefers-reduced-motion:reduce){.dsh-ct-hint[data-visible]{animation:none}}',

  '.dsh-ct-retry{position:absolute;left:-18px;top:2px;width:16px;height:20px;display:flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;background:0 0;color:var(--dsw-alias-state-error-primary);cursor:pointer;z-index:3;-webkit-appearance:none;appearance:none}',
  '.dsh-ct-unconfigured{margin-bottom:4px;font-size:var(--dsh-content-font-size-secondary,13px);line-height:1.5;color:var(--dsw-alias-label-secondary)}',
  '.dsh-ct-retry[data-busy]{cursor:default}',
  '.dsh-ct-retry[data-busy] .dsh-ct-retry-spin{animation:0.9s linear infinite dsh-ct-retry-spin}',
  '@keyframes dsh-ct-retry-spin{to{transform:rotate(360deg)}}',
  '@media (prefers-reduced-motion:reduce){.dsh-ct-retry-spin{animation:none}.dsh-ct-retry[data-busy]{opacity:.45}}',
  '.dsh-ct-retry:focus-visible{outline:none}',
  '.dsh-ct-think-root{flex-direction:column;display:flex}',
  '.dsh-ct-think-root:not([data-expanded]){contain:size layout;height:calc(24px + var(--dsh-content-font-delta,0px))}',
  '.dsh-ct-think-row{position:relative;overflow:hidden}',
  '.dsh-ct-think-root[data-expanded] [data-open] [data-disclosure-row]{z-index:1;background:var(--dsw-alias-bg-base);position:sticky;top:0}',
  '.dsh-ct-think-root[data-state=running] .dsh-ct-think-row:after{content:"";inset-block:0;background:linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--dsw-alias-bg-base) 60%, transparent) 55%, transparent 100%);pointer-events:none;width:300px;animation:2.6s ease-out infinite dsh-ct-reasoning-sweep;position:absolute;left:0}',
  '@keyframes dsh-ct-reasoning-sweep{0%{left:-300px}90%,to{left:100%}}',
  '@media (prefers-reduced-motion:reduce){.dsh-ct-think-root[data-state=running] .dsh-ct-think-row:after{animation:none}}',
  '.dsh-ct-think-leading{flex-shrink:0}',
  '.dsh-ct-think-chevron{color:var(--dsw-alias-label-secondary)}',
  '.dsh-ct-think-title{font-weight:400}',
  '.dsh-ct-think-separator{background:var(--dsw-alias-label-caption);border-radius:1px;flex:none;width:2px;height:2px;margin:0 8px}',
  '.dsh-ct-think-summary{min-width:0;color:var(--dsw-alias-label-tertiary);font-size:var(--dsh-content-font-size-secondary,13px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));white-space:nowrap;flex:auto;overflow:hidden}',
  '.dsh-ct-think-summary-text{text-overflow:ellipsis;display:block;overflow:hidden}',
  '.dsh-ct-think-summary[data-streaming]{mask-image:linear-gradient(90deg,currentcolor calc(100% - 48px),transparent)}',
  '.dsh-ct-think-summary[data-streaming] .dsh-ct-think-summary-text{text-overflow:clip;overflow:visible}',
  '.dsh-ct-think-root:not([data-preview]) .dsh-ct-think-separator,.dsh-ct-think-root:not([data-preview]) .dsh-ct-think-summary{display:none}',
  '.dsh-ct-think-body{padding:4px 0 4px calc(22px + var(--dsh-content-font-delta,0px));min-width:0}',
  '.dsh-ct-visually-hidden{clip:rect(0 0 0 0);white-space:nowrap;width:1px;height:1px;position:absolute;overflow:hidden}',
].join('');

export type ProseMark = 'translated' | 'failed' | null;

export type ProseAction = 'toggle' | 'retry' | null;

interface ProsePresentation {
  className: string;
  action: ProseAction;
}

const PROSE_BY_MARK: Record<Exclude<ProseMark, null>, ProsePresentation> = {
  translated: { className: 'dsh-ct-prose-translated', action: 'toggle' },
  failed: { className: 'dsh-ct-prose-failed', action: 'retry' },
};

export const PROSE_BASE_CLASS = 'dsh-ct-prose';

function prosePresentation(mark: ProseMark): ProsePresentation | null {
  return mark === null ? null : PROSE_BY_MARK[mark];
}

export function proseAction(mark: ProseMark): ProseAction {
  return prosePresentation(mark)?.action ?? null;
}

export function proseClassNames(mark: ProseMark): string | undefined {
  const presentation = prosePresentation(mark);
  return presentation === null ? void 0 : `${PROSE_BASE_CLASS} ${presentation.className}`;
}

export const HOTSPOT_CLASS = 'dsh-ct-hotspot';

export const HINT_BUBBLE_CLASS = 'dsh-ct-hint';

export const RETRY_CLASS = 'dsh-ct-retry';

export const RETRY_BUSY_ATTR = 'data-busy';

export const RETRY_SPIN_CLASS = 'dsh-ct-retry-spin';

export function mountAssistantStyles(): void | (() => void) {
  if (typeof document === 'undefined') return;
  const tag = document.createElement('style');
  tag.dataset.plugin = '@lynn123411/dsh-chat-translate';
  tag.dataset.pluginCss = STYLE_TAG_ID;
  tag.textContent = ASSISTANT_CSS;
  document.head.appendChild(tag);
  return () => tag.remove();
}
