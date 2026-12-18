export const CARD_CSS = `
.dsh-np-form {
  max-width: 680px;
  --np-card-inset: clamp(10px, 4%, 16px);
  display: flex;
  flex-direction: column;
  gap: 24px;
  min-width: 0;
  padding: 8px 0;
  color: var(--dsw-alias-label-primary);
}
.dsh-np-group { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.dsh-np-group-head, .dsh-np-row, .dsh-np-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  overflow-wrap: anywhere;
}
.dsh-np-group-title { margin: 0; font-size: 13px; font-weight: 500; line-height: 22px; }
.dsh-np-group-head { padding-inline-end: var(--np-card-inset); }
.dsh-np-card {
  min-width: 0;
  padding-inline: var(--np-card-inset);
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}
.dsh-np-row, .dsh-np-alert { padding-block: 12px; }
.dsh-np-row + .dsh-np-row, .dsh-np-alert { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-np-row-text { min-width: 0; }
.dsh-np-row-title { font-size: 14px; line-height: 20px; }
.dsh-np-row-hint, .dsh-np-state, .dsh-np-alert-text {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-np-row-hint { margin-top: 4px; }
.dsh-np-row-field { flex: none; display: flex; }
.dsh-np-subrows { padding-inline-start: 16px; padding-bottom: 6px; }
.dsh-np-subrows > .dsh-np-row { padding-block: 8px; border: 0; }
.dsh-np-alert { flex-wrap: wrap; }
.dsh-np-alert-text { flex: 1 1 12em; color: var(--dsw-alias-state-error-primary); }
.dsh-np-state { padding-block: 8px; }
.dsh-np-translation {
  container-type: inline-size;
  padding-bottom: var(--np-card-inset);
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dsh-np-endpoint { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); column-gap: 16px; }
.dsh-np-translation .dsh-np-endpoint > div + div { border-top: 0; }
.dsh-np-translation input { min-width: 0; }
.dsh-np-key {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 10px;
  align-items: center;
  padding-block: 4px 16px;
}
.dsh-np-key > div { display: contents; }
.dsh-np-key > div > :is(div, p) { grid-column: 1 / -1; }
.dsh-np-key > button { grid-area: 2 / 2; }
.dsh-np-key:not(:has(button)) input { grid-column: 1 / -1; }
.dsh-np-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 14px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dsh-np-actions [role=status] { flex: 1 1 14em; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsh-np-actions [data-state=success] { color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 65%, var(--dsw-alias-label-primary)); }
.dsh-np-actions [data-state=failed] { color: var(--dsw-alias-state-error-primary); }
@container (max-width: 540px) {
  .dsh-np-endpoint { grid-template-columns: minmax(0, 1fr); }
  .dsh-np-translation .dsh-np-endpoint > div + div { padding-top: 4px; }
}
@container (max-width: 300px) {
  .dsh-np-key { grid-template-columns: minmax(0, 1fr); }
  .dsh-np-key > button { grid-area: auto; justify-self: start; }
}
.dsh-np-preview { padding-block: 16px; min-width: 0; }
.dsh-np-preview-actions {
  display: flex;
  justify-content: flex-end;
  padding-block: 12px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dsh-np-readonly { padding-block: 0; }
.dsh-np-translation-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px var(--np-card-inset);
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-np-translation-status-label { color: var(--dsw-alias-label-primary); }
.dsh-np-translation-status-open { margin-inline-start: auto; }
.dsh-np-preview-samples {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 0.5px solid var(--dsw-alias-border-l2);
}
.dsh-np-preview-sample {
  padding: 4px 10px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-np-preview-image { display: block; width: 48px; height: 32px; }
`;
