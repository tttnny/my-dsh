export const CARD_CSS = `
.dsh-np-form{display:flex;flex-direction:column;gap:28px;padding:8px 0 0;max-width:720px}
.dsh-np-group{display:flex;flex-direction:column;gap:10px}
.dsh-np-group-head{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:22px}
.dsh-np-group-title{font-size:13px;font-weight:500;line-height:22px;margin:0;color:var(--dsw-alias-label-primary)}
.dsh-np-master{margin-inline-end:calc(16px + 1px)}
.dsh-np-card{display:flex;flex-direction:column;padding:0 16px;border:1px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-bg-layer-2)}
.dsh-np-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:16px 0}
.dsh-np-row:not(:last-child){border-bottom:1px solid var(--dsw-alias-border-l2)}
.dsh-np-row-text{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 0}
.dsh-np-row-title{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary)}
.dsh-np-row-hint{font-size:12px;line-height:18px;margin:0;color:var(--dsw-alias-label-tertiary)}
.dsh-np-row-field{flex:none;display:flex;align-items:center;gap:8px}
.dsh-np-row:has(+ .dsh-np-subrows){border-bottom:0;padding-bottom:8px}
.dsh-np-subrows{display:flex;flex-direction:column;margin:0 0 12px 8px;padding:4px 8px 4px 12px;border-radius:var(--dsw-radius-md);background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent)}
.dsh-np-subrows > .dsh-np-row{padding:8px 0;border-bottom:0}
.dsh-np-alert{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0}
.dsh-np-alert-text{min-width:0;margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-error)}
.dsh-np-state{margin:0;padding:8px 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsh-np-preview{padding:16px 0;min-width:0}
`;
