import type { ReactNode } from 'react'
import { MailOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SurfacePanel } from '@/components/layout/SurfacePanel'

interface Choice {
  label: string
  onClick: () => void
  disabled?: boolean
  testId: string
}

/** Someone asked this person to join a club or a game: the question, and its two answers. */
export function InviteRow({ children, accept, decline, testId }: { children: ReactNode; accept: Choice; decline: Choice; testId?: string }) {
  return (
    <SurfacePanel elevation="panel" padding="none" data-testid={testId} className="flex flex-col gap-3 border-primary px-4 py-3 sm:flex-row sm:items-center">
      <MailOpen size={20} className="hidden shrink-0 text-primary sm:block" aria-hidden />
      <p className="min-w-0 flex-1 break-words text-sm">{children}</p>
      <div className="flex justify-end gap-2">
        {[decline, accept].map((choice) => (
          <Button key={choice.testId} variant={choice === accept ? 'default' : 'ghost'} className="h-11" onClick={choice.onClick} disabled={choice.disabled} data-testid={choice.testId}>{choice.label}</Button>
        ))}
      </div>
    </SurfacePanel>
  )
}
