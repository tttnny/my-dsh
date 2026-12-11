export const CARD_CSS = `
.dsh-np-form {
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
.dsh-np-master { flex: none; margin-inline-end: var(--np-card-inset); }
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
.dsh-np-preview { padding-block: 16px; min-width: 0; overflow-x: auto; }
`;
