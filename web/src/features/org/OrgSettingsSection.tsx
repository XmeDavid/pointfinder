import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { PageRow } from '@/components/layout/PageSection'
import { Button } from '@/components/ui/button'
import { ConfirmDeleteDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { useDeleteOrg, useUpdateOrg } from '../../hooks/mutations/useOrgMutations'
import { useWorkspaceContext } from '../../stores/workspaceContext'

interface Props {
  orgId: string
  orgName: string
  /** Deleting a club is the creator's call alone; renaming is not. */
  canDelete: boolean
}

/**
 * Rows to rename and delete the active club, on the members page so every
 * membership decision lives on one surface. Both actions are audited
 * server-side; the client only guards the obvious mistakes.
 */
export function OrgSettingsSection({ orgId, orgName, canDelete }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const setActive = useWorkspaceContext((s) => s.setActive)
  const rename = useUpdateOrg(orgId)
  const deleteOrg = useDeleteOrg()
  const [name, setName] = useState(orgName)
  const [confirmingDelete, setConfirmingDelete] = useState(false)

  const trimmed = name.trim()
  const unchanged = trimmed === orgName
  const canSave = trimmed.length > 0 && !unchanged && !rename.isPending

  const handleRename = () => {
    if (!canSave) return
    rename.mutate(trimmed)
  }

  const handleDelete = () => {
    deleteOrg.mutate(orgId, {
      onSuccess: () => {
        setConfirmingDelete(false)
        // The workspace we were standing in no longer exists.
        setActive({ type: 'personal' })
        navigate('/dashboard')
      },
    })
  }

  return (
    <div data-testid="org-settings" className="divide-y divide-border">
      <PageRow label={<label htmlFor="org-name">{t('workspace.orgName')}</label>}>
        <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); handleRename() }}>
          <Input id="org-name" value={name} onChange={(event) => setName(event.target.value)} data-testid="org-name-input" className="h-11 min-w-48 flex-1" />
          <Button type="submit" className="h-11" disabled={!canSave} loading={rename.isPending} data-testid="org-rename-save">{t('common.save')}</Button>
        </form>
        {rename.isError && <p className="mt-2 text-destructive" role="alert">{t('common.serverError')}</p>}
        {rename.isSuccess && trimmed === rename.variables && (
          <p className="mt-2 font-normal text-muted-foreground" role="status" data-testid="org-rename-saved">{t('org.renamed')}</p>
        )}
      </PageRow>

      {canDelete && (
        <PageRow
          label={t('org.deleteTitle')}
          data-testid="org-danger-zone"
          action={
            <Button variant="outline" className="h-11 border-destructive text-destructive" onClick={() => setConfirmingDelete(true)} disabled={deleteOrg.isPending} data-testid="org-delete-btn">
              {t('org.deleteAction')}
            </Button>
          }
        >
          <p className="font-normal text-muted-foreground">{t('org.deleteDesc')}</p>
          {deleteOrg.isError && <p className="mt-2 text-destructive" role="alert">{t('common.serverError')}</p>}
        </PageRow>
      )}

      <ConfirmDeleteDialog
        open={confirmingDelete}
        onConfirm={handleDelete}
        onCancel={() => setConfirmingDelete(false)}
        title={t('org.deleteTitle')}
        description={t('org.deleteConfirm', { name: orgName })}
        confirmLabel={t('org.deleteAction')}
      />
    </div>
  )
}
