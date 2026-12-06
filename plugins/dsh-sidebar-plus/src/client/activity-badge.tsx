import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client';
import { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { SnapshotSource } from './workspace-activity.ts';

export const ACTIVITY_BADGE_SLOT = 'sidebar.toggle.badge';

export function ActivityBadge({ description }: { description: SnapshotSource<string> }) {
  const id = useId();
  const marker = useRef<HTMLSpanElement>(null);
  const label = useSyncExternalStore(description.subscribe, description.getSnapshot);

  useLayoutEffect(() => {
    const button = marker.current?.closest('button');
    if (!button) return;
    const descriptionIds = () => (button.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
    button.setAttribute('aria-describedby', [...descriptionIds(), id].join(' '));
    return () => {
      const remaining = descriptionIds().filter(value => value !== id);
      if (remaining.length) button.setAttribute('aria-describedby', remaining.join(' '));
      else button.removeAttribute('aria-describedby');
    };
  }, [id]);

  return <span ref={marker} className="dsh-sbp-activity-badge"><span id={id} className="dsh-sbp-visually-hidden">{label}</span></span>;
}
