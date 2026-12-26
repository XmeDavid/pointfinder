import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useUpdateOrgPermissions } from '../../hooks/mutations/useOrgMutations'
import { OrgPermission, type OrgMember } from '../../types/organization'
import { permissionLabels } from './permissions'

interface Props {
  orgId: string
  member: OrgMember
  onClose: () => void
}

export function MemberPermissionsDialog({ orgId, member, onClose }: Props) {
  const { t } = useTranslation()
  const [perms, setPerms] = useState(member.permissions)
  const updatePerms = useUpdateOrgPermissions(orgId)

  const toggle = (bit: number) => {
    if (bit === OrgPermission.OPERATE_GAMES) return
    setPerms((prev) => prev ^ bit)
  }

  const handleSave = () => {
    updatePerms.mutate(
      { userId: member.userId, permissions: perms },
      { onSuccess: () => onClose() },
    )
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="max-w-sm" onClose={onClose} data-testid="member-permissions-dialog">
        <DialogHeader>
          <DialogTitle>{t('org.editPermissions', { name: member.name })}</DialogTitle>
          <DialogDescription>{t('org.editPermissionsHint')}</DialogDescription>
        </DialogHeader>
        <div className="divide-y divide-border">
          {permissionLabels.map(({ permission, label }) => (
            <label key={permission} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={(perms & permission) !== 0}
                onChange={() => toggle(permission)}
                disabled={permission === OrgPermission.OPERATE_GAMES}
                className="size-5 accent-primary"
              />
              {t(label)}
            </label>
          ))}
        </div>
        {updatePerms.isError && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {t('common.serverError')}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={updatePerms.isPending}
            data-testid="member-permissions-save"
          >
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
