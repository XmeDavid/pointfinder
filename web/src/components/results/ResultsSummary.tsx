import type { ReactNode } from 'react'
import { SurfacePanel } from '@/components/layout/SurfacePanel'
import { cn } from '@/lib/utils'

export function ResultsSummary({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('grid grid-cols-2 gap-3 lg:grid-cols-4', className)}>{children}</div>
}

export function ResultsStat({ label, value, tone = 'default' }: { label: string; value: ReactNode; tone?: 'default' | 'pending' | 'success' }) {
  return (
    <SurfacePanel padding="sm" className="flex flex-col justify-between">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('mt-1 font-display text-2xl font-bold tabular-nums', tone === 'pending' && 'text-warning', tone === 'success' && 'text-success')}>{value}</div>
    </SurfacePanel>
  )
}
