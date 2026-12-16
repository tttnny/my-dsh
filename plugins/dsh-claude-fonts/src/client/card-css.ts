export const CARD_CSS = `
.dsh-cf-form {
  max-width: 680px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  padding: 8px 0;
  color: var(--dsw-alias-label-primary);
}
.dsh-cf-group { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsh-cf-title { margin: 0; font-size: 13px; font-weight: 500; line-height: 22px; }
.dsh-cf-hint, .dsh-cf-state {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.dsh-cf-card {
  min-width: 0;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}
.dsh-cf-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  overflow-wrap: anywhere;
}
.dsh-cf-row + .dsh-cf-row, .dsh-cf-alert { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-cf-row-text { min-width: 0; }
.dsh-cf-row-title { font-size: 14px; line-height: 20px; }
.dsh-cf-row-hint { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-cf-row-field { flex: none; display: flex; }
.dsh-cf-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}
.dsh-cf-alert p { margin: 0; }
.dsh-cf-sample-section { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.dsh-cf-sample {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}
.dsh-cf-sample-line { margin: 0; font-size: 14px; line-height: 22px; overflow-wrap: anywhere; }
.dsh-cf-sample-prose { font-family: var(--dsh-claude-font-prose, var(--dsw-font-family)); }
.dsh-cf-sample-ui { font-family: var(--dsh-claude-font-ui, var(--dsw-font-family)); }
.dsh-cf-sample-code { font-family: var(--dsh-claude-font-code, var(--ds-font-family-code, monospace)); font-size: 13px; }
.dsh-cf-state { padding-block: 8px; }
`;
