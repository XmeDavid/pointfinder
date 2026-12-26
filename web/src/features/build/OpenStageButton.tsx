import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useActivateStage } from '@/hooks/mutations/useStageMutations'
import { Button } from '@/components/ui/button'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { useToast } from '@/hooks/useToast'
import { getApiErrorMessage } from '@/lib/api/errors'
import type { Stage } from '@/types/stage'

/** Opens a closed stage for every team. It cannot be closed again during the event, so it asks first. */
export function OpenStageButton({ gameId, stage, className }: { gameId: string; stage: Stage; className?: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const activate = useActivateStage(gameId)
  const [confirming, setConfirming] = useState(false)

  return (
    <>
      <Button
        size="sm"
        className={className}
        loading={activate.isPending}
        onClick={() => setConfirming(true)}
        data-testid="open-stage-btn"
      >
        {t('build.stageEditor.openNow')}
      </Button>
      <ConfirmDeleteDialog
        open={confirming}
        variant="default"
        title={t('build.stageEditor.openTitle', { stage: stage.name })}
        description={t('build.stageEditor.openDescription', { count: stage.baseIds.length })}
        confirmLabel={t('build.stageEditor.openNow')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false)
          activate.mutate(stage.id, {
            onError: (error) => toast.error(getApiErrorMessage(error, t('build.stageEditor.openFailed'))),
          })
        }}
      />
    </>
  )
}
