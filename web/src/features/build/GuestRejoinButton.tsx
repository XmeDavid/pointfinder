import { useCallback, useId, useState, useSyncExternalStore, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Input, Label } from '@/components'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import apiClient from '@/lib/api/client'

type Props = { gameId: string; playerId: string; name: string }
type IssuedCode = { code: string; expiresAt: string }

function CodeForm({ gameId, playerId }: Props) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const [reason, setReason] = useState('')
  const [issued, setIssued] = useState<IssuedCode | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const deadline = issued ? Date.parse(issued.expiresAt) : Infinity
  const subscribe = useCallback((notify: () => void) => {
    if (!Number.isFinite(deadline)) return () => {}
    let timer: ReturnType<typeof setTimeout>
    const checkDeadline = () => {
      const remaining = deadline - Date.now()
      if (remaining > 0) timer = setTimeout(checkDeadline, remaining)
      else notify()
    }
    checkDeadline()
    return () => clearTimeout(timer)
  }, [deadline])
  const expired = useSyncExternalStore(subscribe, () => Date.now() >= deadline)

  async function issue(event: FormEvent) {
    event.preventDefault()
    if (!reason.trim() || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const result = await apiClient.post<IssuedCode>(`/games/${gameId}/players/${playerId}/rejoin-code`, { reason: reason.trim() })
      setIssued(result.data)
    } catch { setFailed(true) } finally { setBusy(false) }
  }

  if (issued && !expired) return <div role="status" className="space-y-2">
    <p>{t('playerApp.join.shareCode')}</p><p className="break-all font-mono text-lg font-semibold">{issued.code}</p>
    <p>{t('playerApp.join.expiresAt', { time: new Date(deadline).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) })}</p>
  </div>
  return <form onSubmit={issue} className="space-y-3">
    {expired && <Alert variant="warning" role="status">{t('playerApp.join.codeExpired')}</Alert>}
    <Label htmlFor={id}>{t('command.rescue.reasonLabel')}</Label>
    <Input id={id} required maxLength={500} value={reason} onChange={event => setReason(event.target.value)} />
    {failed && <Alert variant="destructive" role="alert">{t('playerApp.join.issueFailed')}</Alert>}
    <Button type="submit" disabled={busy || !reason.trim()}>{t(busy ? 'common.loading' : 'playerApp.join.issueCode')}</Button>
  </form>
}

export function GuestRejoinButton(props: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return <>
    <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{t('playerApp.join.issueCode')}</Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent><DialogHeader><DialogTitle>{t('playerApp.join.issueFor', { name: props.name })}</DialogTitle></DialogHeader>
        {open && <CodeForm {...props} />}
      </DialogContent>
    </Dialog>
  </>
}
