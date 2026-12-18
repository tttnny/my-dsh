export const CARD_CSS = `
.dsh-theme-panel { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.dsh-cf-state { margin: 0; padding-block: 4px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-cf-sample { display: flex; flex-direction: column; gap: 10px; padding: 16px; }
.dsh-cf-sample-line { margin: 0; font-size: 14px; line-height: 22px; overflow-wrap: anywhere; }
.dsh-cf-sample-prose { font-family: var(--dsh-claude-font-prose, var(--dsw-font-family)); }
.dsh-cf-sample-ui { font-family: var(--dsh-claude-font-ui, var(--dsw-font-family)); }
.dsh-cf-sample-code { font-family: var(--dsh-claude-font-code, var(--ds-font-family-code, monospace)); font-size: 13px; }
.dsh-theme-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dsh-theme-grid > .my-dsh-config-row { padding: 10px 16px; border-top: 0; }
.dsh-theme-grid > .my-dsh-config-row:nth-child(n + 3) { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-theme-grid > .my-dsh-config-row:nth-child(even) { border-inline-start: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-theme-grid + .my-dsh-config-row { border-top: 0.5px solid var(--dsw-alias-border-l2); }
@media (max-width: 520px) {
  .dsh-theme-grid { grid-template-columns: minmax(0, 1fr); }
  .dsh-theme-grid > .my-dsh-config-row + .my-dsh-config-row { border-top: 0.5px solid var(--dsw-alias-border-l2); }
  .dsh-theme-grid > .my-dsh-config-row:nth-child(even) { border-inline-start: 0; }
}
.dsh-theme-subrows {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding-inline-start: 12px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-module-platform) 42%, transparent);
}
.dsh-theme-subrows > .my-dsh-config-row { padding: 10px 16px; border-top: 0; }
.dsh-theme-subrows > .my-dsh-config-row:nth-child(even) { border-inline-start: 0.5px solid var(--dsw-alias-border-l2); }
@media (max-width: 520px) {
  .dsh-theme-subrows { grid-template-columns: minmax(0, 1fr); }
  .dsh-theme-subrows > .my-dsh-config-row + .my-dsh-config-row { border-top: 0.5px solid var(--dsw-alias-border-l2); }
  .dsh-theme-subrows > .my-dsh-config-row:nth-child(even) { border-inline-start: 0; }
}
.dsh-np-preview { padding: 16px; min-width: 0; }
.dsh-np-preview-samples { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 12px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-np-preview-file {
  display: flex; align-items: center; gap: 10px; flex: 1 1 200px; min-width: 0;
  box-sizing: border-box; height: 60px; padding: 8px 10px;
  border: 0.5px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary);
}
.dsh-np-preview-tile {
  display: grid; place-items: center; flex: none; width: 40px; height: 40px; box-sizing: border-box;
  border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-card-tile-fill); color: var(--dsw-alias-link);
}
.dsh-np-preview-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; line-height: 20px; }
.dsh-np-preview-image { display: block; width: 48px; height: 32px; border-radius: var(--dsw-radius-sm); }
.dsh-np-preview-actions { display: flex; justify-content: flex-end; padding: 10px 16px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-theme-translation-row { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.dsh-theme-status-pill { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-theme-status-pill[data-active='true'] { color: var(--dsw-alias-link); font-weight: 500; }
.dsh-sbp-delay-field { display: inline-flex; align-items: center; gap: 6px; }
.dsh-sbp-delay-input { box-sizing: border-box; width: 76px; }
.dsh-sbp-delay-input input { width: 100%; text-align: end; }
.dsh-sbp-delay-unit { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-sbp-settings-status { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }
.dsh-sbp-settings-degraded { padding: 12px 16px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-settings-card-fill); }
.dsh-sbp-setting-label { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-label-primary)); font-size: 13px; font-weight: 500; line-height: 1.5; }
.dsh-sbp-setting-hint { margin-top: 4px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dsh-np-translation { display: flex; flex-direction: column; gap: 12px; padding: 12px 16px 16px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-np-endpoint { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 520px) { .dsh-np-endpoint { grid-template-columns: minmax(0, 1fr); } }
.dsh-np-key { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
.dsh-np-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-np-actions [data-state='success'] { color: var(--dsw-alias-state-success-primary); }
.dsh-np-actions [data-state='failed'] { color: var(--dsw-alias-state-error-primary); }
.dsh-np-alert-text { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); }
.dsh-np-state { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
`;
