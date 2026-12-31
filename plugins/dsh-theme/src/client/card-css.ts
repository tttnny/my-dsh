export const CARD_CSS = `
.dsh-cf-state { margin: 0; padding-block: 4px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-cf-toolbar { display: flex; justify-content: flex-end; padding-bottom: 2px; }
.dsh-cf-sample { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 10px 16px; padding: 12px 16px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-cf-sample-line { margin: 0; font-size: 14px; line-height: 22px; overflow-wrap: anywhere; font-family: var(--dsh-claude-font-prose, var(--dsw-font-family)); }
.dsh-cf-enhance-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(260px, 100%), 1fr)); gap: 0.5px; border-radius: inherit; overflow: hidden; background: var(--dsw-alias-border-l2); }
.dsh-cf-enhance-grid > .my-dsh-config-row { border-top: 0; background: var(--dsw-alias-settings-card-fill); }
.dsh-np-preview { padding: 16px; min-width: 0; }
.dsh-np-preview-blocks { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 12px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-np-preview-blocks [data-changed-files] { flex: 1 1 240px; max-width: 380px; }
.dsh-np-preview-image { display: block; width: 48px; height: 32px; border-radius: var(--dsw-radius-sm); }
.dsh-sbp-settings-degraded { padding: 12px 16px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-settings-card-fill); }
.dsh-sbp-setting-label { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-label-primary)); font-size: 13px; font-weight: 500; line-height: 1.5; }
.dsh-sbp-setting-hint { margin-top: 4px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
`;
