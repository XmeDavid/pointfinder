import type { HTMLAttributes, ReactNode } from 'react'
import { Scene } from '@/components/illustration/Scene'
import type { SceneName } from '@/components/illustration/scenes'
import { cn } from '@/lib/utils'

interface EmptyStateProps extends HTMLAttributes<HTMLDivElement> {
  icon?: ReactNode;
  /** A picture instead of an icon. For whole pages and first visits, never inside dense panels. */
  scene?: SceneName;
  title: string;
  description?: string;
  action?: ReactNode;
  density?: 'compact' | 'default';
  'data-testid'?: string;
}

export function EmptyState({
  icon,
  scene,
  title,
  description,
  action,
  className,
  density = 'default',
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex h-full flex-col items-center justify-center text-center',
        density === 'compact' ? 'gap-2 p-4' : 'gap-3 p-8',
        className,
      )}
      {...props}
    >
      {scene ? <Scene name={scene} size={200} className="-mb-1" /> : icon && <div className="text-muted-foreground">{icon}</div>}
      <h3 className={scene ? 'font-display text-xl font-bold text-foreground' : 'text-sm font-medium text-foreground'}>{title}</h3>
      {description && (
        <p className={scene ? 'max-w-sm text-sm text-muted-foreground' : 'max-w-[240px] text-xs text-muted-foreground'}>
          {description}
        </p>
      )}
      {action}
    </div>
  );
}
