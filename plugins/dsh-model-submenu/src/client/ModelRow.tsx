
import type { ReactNode } from 'react';
import { IconCheckOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import { StarIcon } from './icons.tsx';
import css from './ModelOptions.module.css';

export interface ModelRowProps {
  readonly name: string;
  readonly badge?: ReactNode | undefined;
  readonly selected: boolean;
  readonly busy: boolean;
  readonly favorited: boolean;
  readonly meta?: string | undefined;
  readonly starLabel?: string | undefined;
  readonly onPick: () => void;
  readonly onToggleFavorite: () => void;
  readonly children?: ReactNode;
}

export function ModelRow({
  name, badge, selected, busy, favorited, meta, starLabel,
  onPick, onToggleFavorite, children,
}: ModelRowProps) {
  return <div
    className={css.row}
    data-selected={selected ? '' : undefined}
    data-favorited={favorited ? '' : undefined}
  >
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      className={css.rowPick}
      title={name}
      disabled={busy}
      onClick={onPick}
    >
      <span className={css.rowCopy}>
        <span className={css.rowHead}>
          <span className={css.rowName}>{name}</span>
          {badge}
        </span>
        {meta !== undefined && meta !== '' && <span className={css.rowMeta}>{meta}</span>}
      </span>
    </button>
    <button
      type="button"
      className={css.starButton}
      aria-pressed={favorited}
      aria-label={starLabel}
      disabled={busy}
      onClick={onToggleFavorite}
    >
      <StarIcon />
    </button>
    <span className={css.check} aria-hidden={!selected}>{selected ? <IconCheckOutlineRegular /> : null}</span>
    {children}
  </div>;
}
