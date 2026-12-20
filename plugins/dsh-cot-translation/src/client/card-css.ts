export const CARD_CSS = `
.dsh-cot-translation-row { display: inline-flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.dsh-cot-status-pill { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dsh-cot-status-pill[data-active='true'] { color: var(--dsw-alias-link); font-weight: 500; }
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
