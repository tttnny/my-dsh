import { useEffect, useState } from 'react';
import { Button, SettingsSecretField } from '@deepseek-ai/dsh-client-ui-primitives/client';
import type { TranslationKey } from './translation-key.ts';

interface KeyProps {
  id: string;
  base: string;
  text: string;
  removing: boolean;
  disabled: boolean;
  saving: boolean;
  describe: TranslationKey['describe'];
  edit: (field: string, value: string) => void;
  t: (key: string) => string;
  fieldLabel: string;
}

export function TranslationKeyField({ id, base, text, removing, disabled, saving, describe, edit, t, fieldLabel }: KeyProps) {
  const [status, setStatus] = useState<{ base: string; configured: boolean; writable: boolean }>();
  useEffect(() => {
    if (saving) return;
    let live = true;
    const timer = setTimeout(() => {
      void describe(base).then(info => {
        if (live) setStatus(info && { base, ...info });
      }).catch(() => { if (live) setStatus(undefined); });
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [base, saving, describe]);
  const current = status?.base === base ? status : undefined;
  const label = removing ? 'keyRemoving' : text.trim() ? 'keyPending' : !current ? 'keyUnknown' : current.configured ? 'keyStored' : 'keyEmpty';
  return <div className="dsh-np-key">
    <SettingsSecretField id={id} label={fieldLabel} text={text} configured={!!current?.configured}
      stateLabel={t(label)} hint={t('keyHint')} disabled={disabled || removing || current?.writable === false}
      onEdit={value => edit('openAIKey', value)} />
    {(removing || (current?.configured && current.writable && !text)) && <Button size="sm" disabled={disabled}
      onClick={() => edit('removeOpenAIKey', removing ? '' : 'remove')}>
      {t(removing ? 'keyUndo' : 'keyRemove')}
    </Button>}
  </div>;
}
