import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { useId, type ReactNode } from 'react';

const styles = `
.my-dsh-config-form {
  max-width: 680px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  padding: 8px 0;
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
}
.my-dsh-config-form-wide { max-width: none; }
.my-dsh-config-group { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.my-dsh-config-title { margin: 0; font-size: 13px; font-weight: 500; line-height: 22px; }
.my-dsh-config-hint {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}
.my-dsh-config-card {
  min-width: 0;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}
.my-dsh-config-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  overflow-wrap: anywhere;
}
.my-dsh-config-row + .my-dsh-config-row, .my-dsh-config-alert { border-top: 0.5px solid var(--dsw-alias-border-l2); }
.my-dsh-config-row-text { min-width: 0; }
.my-dsh-config-row-title { font-size: 14px; line-height: 20px; }
.my-dsh-config-row-hint { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.my-dsh-config-row-field { display: flex; flex: none; max-width: 100%; }
.my-dsh-config-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-state-error-primary);
}
.my-dsh-config-alert p { margin: 0; }
`;

type Content = { children: ReactNode };

export function ConfigPage({ children, wide = false }: Content & { wide?: boolean }) {
  return <div className={wide ? 'my-dsh-config-form my-dsh-config-form-wide' : 'my-dsh-config-form'}><style>{styles}</style>{children}</div>;
}

export function ConfigGroup({ title, hint, children }: Content & { title: string; hint?: string }) {
  const id = useId();
  return (
    <section className="my-dsh-config-group" aria-labelledby={id}>
      <h3 className="my-dsh-config-title" id={id}>{title}</h3>
      {hint && <p className="my-dsh-config-hint">{hint}</p>}
      <div className="my-dsh-config-card">{children}</div>
    </section>
  );
}

interface RowProps {
  label: string;
  hint?: string;
  field?: string;
}

type ControlProps = { label: string; describedBy?: string };

export function ConfigRow({ label, hint, field, children }: RowProps & { children: (props: ControlProps) => ReactNode }) {
  const id = useId();
  return (
    <div className="my-dsh-config-row">
      <div className="my-dsh-config-row-text">
        <div className="my-dsh-config-row-title">{label}</div>
        {hint && <p className="my-dsh-config-row-hint" id={id}>{hint}</p>}
      </div>
      <div className="my-dsh-config-row-field" data-config-key={field}>
        {children({ label, describedBy: hint ? id : undefined })}
      </div>
    </div>
  );
}

interface ToggleProps extends RowProps {
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}

export function ConfigSwitch({ checked, disabled, onChange, ...row }: ToggleProps) {
  return (
    <ConfigRow {...row}>
      {props => <Switch {...props} checked={checked} disabled={disabled} onChange={onChange} />}
    </ConfigRow>
  );
}

interface ErrorProps {
  message: string;
  retryLabel: string;
  disabled?: boolean;
  onRetry: () => void;
}

export function ConfigError({ message, retryLabel, disabled, onRetry }: ErrorProps) {
  return (
    <div className="my-dsh-config-alert">
      <p role="alert">{message}</p>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onRetry}>{retryLabel}</Button>
    </div>
  );
}
