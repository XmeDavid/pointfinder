import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, Nfc, Printer } from 'lucide-react'
import { printableTagUrl } from '@/lib/tagUrl'
import { Alert, Button } from '@/components'
import { NfcLinkControl } from '@/components/nfc/NfcLinkControl'
import { NfcStatusBadge } from '@/components/status'
import { QrCodeViewer } from '@/components/common/QrCodeViewer'
import { CodesPrintSheet } from '@/components/common/CodesPrintSheet'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { useBases } from '@/hooks/queries/useBases'
import { useGame } from '@/hooks/queries/useGames'
import { isNative } from '@/platform'
import type { Base } from '@/types'
import { resolveCheckInMethod, resolveCheckInRadiusM } from '@/types/checkIn'
import { SetupPin } from './SetupPin'

/**
 * Tag and code management: every base under the way teams check in there, with the
 * NFC write control on the phone, and QR codes to print one by one or all at once.
 * Codes render in the browser so the print sheet works offline.
 */
export default function NfcTagsPage() {
  const { id: gameId = '' } = useParams()
  return <NfcTagsManager gameId={gameId} standalone />
}

export function NfcTagsManager({ gameId, standalone = false }: { gameId: string; standalone?: boolean }) {
  const { t } = useTranslation()
  const game = useGame(gameId)
  const bases = useBases(gameId)
  const [printOpen, setPrintOpen] = useState(false)
  const [printBaseId, setPrintBaseId] = useState<string | null>(null)

  const groups = useMemo(() => {
    const sorted = [...(bases.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))
    const by = (method: 'NFC' | 'QR' | 'LOCATION') => sorted.filter((base) => resolveCheckInMethod(base.checkInMethod) === method)
    // What still needs a tag comes first.
    return { nfc: by('NFC').sort((a, b) => Number(a.nfcLinked) - Number(b.nfcLinked)), qr: by('QR'), location: by('LOCATION') }
  }, [bases.data])
  const qrCodes = groups.qr.map((base) => ({ id: base.id, name: base.name, value: printableTagUrl(base.id, base.nfcToken) }))
  const Title = standalone ? 'h1' : 'h2'

  return (
    <div className={`${standalone ? 'mx-auto max-w-2xl' : 'w-full'} h-full space-y-6 overflow-y-auto px-4 py-4`} data-testid="nfc-tags-page">
      <header>
        {standalone && (
          <Link to={`/game/${encodeURIComponent(gameId)}`} className="-ml-1 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ChevronLeft className="h-4 w-4" aria-hidden /> {game.data?.name ?? t('common.back')}
          </Link>
        )}
        <Title className={standalone ? 'text-3xl font-bold leading-tight' : 'text-xl font-bold leading-tight'}>{t('checkIn.tagsAndCodes')}</Title>
        <p className="mt-1 text-sm text-muted-foreground">{t('build.tagsPage.intro')}</p>
      </header>

      {bases.isLoading && <LoadingState label={t('common.loading')} />}
      {bases.error && <ErrorState title={t('common.error')} retryLabel={t('common.retry')} onRetry={() => void bases.refetch()} />}
      {bases.data?.length === 0 && (
        <EmptyState icon={<Nfc className="h-6 w-6" aria-hidden />} title={t('build.tagsPage.empty')} description={t('build.tagsPage.emptyHint')} />
      )}

      {groups.nfc.length > 0 && (
        <Group
          title={t('build.tagsPage.nfc')}
          note={t('build.tagsPage.linked', { done: groups.nfc.filter((base) => base.nfcLinked).length, count: groups.nfc.length })}
          alert={!isNative() && groups.nfc.some((base) => !base.nfcLinked) && <Alert variant="info">{t('build.tagsPage.needsPhone')}</Alert>}
        >
          {groups.nfc.map((base) => (
            <Item key={base.id} base={base} trailing={<NfcStatusBadge status={base.nfcLinked ? 'linked' : 'missing'} />}>
              {isNative() && <NfcLinkControl base={base} gameId={gameId} />}
            </Item>
          ))}
        </Group>
      )}

      {qrCodes.length > 0 && (
        <Group
          title={t('build.tagsPage.qr')}
          note={t('build.tagsPage.qrHint')}
          action={
            <Button type="button" variant="outline" className="min-h-11" data-testid="codes-print-all" onClick={() => { setPrintBaseId(null); setPrintOpen(true) }}>
              <Printer className="h-4 w-4" aria-hidden />
              {t('checkIn.printAll')}
            </Button>
          }
        >
          {groups.qr.map((base) => (
            <Item
              key={base.id}
              base={base}
              trailing={
                <>
                  <Button type="button" variant="ghost" className="min-h-11" data-testid={`codes-print-${base.id}`} onClick={() => { setPrintBaseId(base.id); setPrintOpen(true) }}>
                    {t('checkIn.printCode')}
                  </Button>
                  <QrCodeViewer value={printableTagUrl(base.id, base.nfcToken)} size={64} name={base.name} testId={`codes-qr-${base.id}`} />
                </>
              }
            />
          ))}
        </Group>
      )}

      {groups.location.length > 0 && (
        <Group title={t('build.tagsPage.location')} note={t('build.tagsPage.locationHint')}>
          {groups.location.map((base) => (
            <Item
              key={base.id}
              base={base}
              trailing={<span className="text-xs text-muted-foreground">{t('build.tagsPage.within', { meters: resolveCheckInRadiusM(base.checkInRadiusM, game.data?.defaultCheckInRadiusM) })}</span>}
            />
          ))}
        </Group>
      )}

      <CodesPrintSheet
        open={printOpen}
        gameName={game.data?.name ?? ''}
        codes={printBaseId ? qrCodes.filter((code) => code.id === printBaseId) : qrCodes}
        onClose={() => setPrintOpen(false)}
      />
    </div>
  )
}

function Group({ title, note, action, alert, children }: { title: string; note: string; action?: ReactNode; alert?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-display text-base font-bold text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{note}</p>
        </div>
        {action}
      </div>
      {alert}
      <ul className="divide-y divide-border" aria-label={title}>{children}</ul>
    </section>
  )
}

function Item({ base, trailing, children }: { base: Base; trailing: ReactNode; children?: ReactNode }) {
  const { t } = useTranslation()
  return (
    <li className="space-y-2 py-3" data-testid={`nfc-base-${base.id}`}>
      <div className="flex items-center gap-3">
        <SetupPin base={base} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium text-foreground">{base.name}</p>
          {base.hidden && <p className="text-xs text-muted-foreground">{t('bases.hiddenTag')}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">{trailing}</div>
      </div>
      {children}
    </li>
  )
}
