import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useImportGame } from '@/hooks/mutations/useGameMutations'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import { isGameExportDto, type GameExportDto } from '@/lib/api/games'

const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB

export function ImportGameDialog({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const importGame = useImportGame()
  const { active } = useWorkspaceContext()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [parsed, setParsed] = useState<GameExportDto | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reset = () => {
    setFile(null)
    setParsed(null)
    setError(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  const handleClose = () => {
    reset()
    onClose()
  }

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null)
    setParsed(null)
    const f = e.target.files?.[0]
    if (!f) return

    if (!f.name.endsWith('.json')) {
      setError(t('game.invalidFileType'))
      return
    }
    if (f.size > MAX_FILE_SIZE) {
      setError(t('game.fileTooLarge'))
      return
    }

    setFile(f)
    try {
      const text = await f.text()
      const data = JSON.parse(text)
      if (!isGameExportDto(data)) {
        setError(t('import.invalidStructure'))
        return
      }
      setParsed(data)
    } catch {
      setError(t('game.invalidJsonFile'))
    }
  }

  const handleImport = () => {
    if (!parsed) return
    importGame.mutate(
      { gameData: parsed, ...(active.type === 'org' ? { orgId: active.orgId } : {}) },
      {
        onSuccess: (game) => {
          handleClose()
          navigate(`/game/${game.id}`)
        },
        onError: () => setError(t('import.failed')),
      },
    )
  }

  const counts = parsed && ([
    ['bases', parsed.bases.length], ['challenges', parsed.challenges.length], ['teams', parsed.teams?.length],
    ['tags', parsed.tags?.length], ['stages', parsed.stages?.length],
  ] as const).filter(([, count]) => count).map(([what, count]) => t(`import.counts.${what}`, { count }))

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md bg-card">
        <DialogTitle className="font-display text-2xl font-bold leading-tight">{t('import.title')}</DialogTitle>
        <DialogDescription className="mt-1.5">{t('import.description')}</DialogDescription>
        <input
          ref={fileRef}
          type="file"
          accept=".json"
          aria-label={t('import.chooseFile')}
          onChange={handleFile}
          data-testid="import-file-input"
          className="mt-5 w-full text-sm text-muted-foreground file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-md file:border-0 file:bg-muted file:px-4 file:text-sm file:font-medium file:text-foreground"
        />
        {file && parsed && (
          <div className="mt-3 rounded-lg bg-muted px-4 py-3 text-sm">
            <p className="break-words font-semibold">{parsed.game.name}</p>
            <p className="text-muted-foreground">{counts?.join(', ')}</p>
          </div>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-destructive" data-testid="import-error">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" className="h-11" onClick={handleClose}>{t('common.cancel')}</Button>
          <Button className="h-11" onClick={handleImport} disabled={!parsed || importGame.isPending} data-testid="confirm-import-btn">
            {importGame.isPending ? t('import.importing') : t('import.importBtn')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
