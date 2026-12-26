import { useMemo, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTourStore } from '@/features/tutorials/store'
import { useCreateGame } from '@/hooks/mutations/useGameMutations'
import { getApiErrorCode, getApiErrorMessage } from '@/lib/api/errors'
import { contentLanguageOptions } from '@/lib/contentLanguage'
import { useWorkspaceContext } from '@/stores/workspaceContext'
import type { Game } from '@/types'

interface CreateGameDialogProps {
  open: boolean
  onClose: () => void
  /**
   * Called instead of navigating to the new game. The tutorials library needs
   * the game to bind a scenario to before it decides where to go.
   */
  onCreated?: (game: Game) => void
}

export function CreateGameDialog({ open, onClose, onCreated }: CreateGameDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-md bg-card">
        <CreateGameForm onClose={onClose} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  )
}

/** Asks for a name and nothing else. It lives only while the dialog is open, so it always starts empty. */
function CreateGameForm({ onClose, onCreated }: Omit<CreateGameDialogProps, 'open'>) {
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const createGame = useCreateGame()
  const firstGameRun = useTourStore((s) => s.activeScenario === 'first-game')
  const { active } = useWorkspaceContext()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  // OW-33: unknown until the organizer says; never guessed from the interface language.
  const [contentLanguage, setContentLanguage] = useState('')
  const [more, setMore] = useState(false)
  const languageOptions = useMemo(() => contentLanguageOptions(i18n.language), [i18n.language])
  const [error, setError] = useState<string | null>(null)
  // Practice games are always personal, so a club is not named during the first-game run.
  const club = active.type === 'org' && !firstGameRun ? active : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setError(null)
    let game: Game
    try {
      game = await createGame.mutateAsync({
        name: name.trim(),
        description: description.trim(),
        ...(contentLanguage ? { contentLanguage } : {}),
        // Inside the first-game tutorial the server marks this as a practice
        // game; outside a run the flag is simply ignored.
        ...(firstGameRun ? { tutorialScenario: 'first-game' } : club ? { orgId: club.orgId } : {}),
      })
    } catch (err) {
      // At the active-game limit the answer is a plan, not a retry.
      if (getApiErrorCode(err) === 'QUOTA_ACTIVE_GAMES_EXCEEDED') {
        onClose()
        navigate('/billing')
        return
      }
      setError(getApiErrorMessage(err, t('common.unknownError')))
      return
    }
    onClose()
    if (onCreated) onCreated(game)
    else navigate(`/game/${game.id}`)
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)}>
      <DialogTitle className="font-display text-2xl font-bold leading-tight">{t('createGame.title')}</DialogTitle>
      <DialogDescription className="mt-1.5">{club ? t('createGame.introClub', { club: club.orgName }) : t('createGame.intro')}</DialogDescription>
      <div className="mt-5 flex flex-col gap-1.5">
        <Label htmlFor="game-name">{t('createGame.name')}</Label>
        <Input id="game-name" data-testid="game-name-input" required value={name} onChange={(e) => setName(e.target.value)} placeholder={t('createGame.namePlaceholder')} className="h-12 text-base" />
      </div>
      <button type="button" aria-expanded={more} aria-controls="create-game-more" onClick={() => setMore(!more)} data-testid="create-game-more-btn" className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronDown size={16} className={more ? 'rotate-180' : ''} aria-hidden />
        {t('createGame.more')}
      </button>
      <div id="create-game-more" hidden={!more} className="space-y-4 pb-1 pt-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="game-description">{t('createGame.description')}</Label>
          <Textarea id="game-description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('createGame.descriptionPlaceholder')} rows={3} className="resize-none text-base sm:text-sm" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="create-game-content-language">{t('gameSettings.contentLanguage')}</Label>
          <Select id="create-game-content-language" data-testid="create-game-content-language" value={contentLanguage} onChange={(e) => setContentLanguage(e.target.value)} aria-describedby="create-game-content-language-hint" className="min-h-11 text-base sm:text-sm">
            <option value="">{t('gameSettings.contentLanguageUnknown')}</option>
            {languageOptions.map((option) => <option key={option.code} value={option.code}>{option.name}</option>)}
          </Select>
          <p id="create-game-content-language-hint" className="text-xs text-muted-foreground">{t('gameSettings.contentLanguageHint')}</p>
        </div>
      </div>
      {error && <p className="mt-3 text-sm text-destructive" role="alert" data-testid="create-game-error">{error}</p>}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" className="h-11" onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" className="h-11" data-testid="game-save-btn" loading={createGame.isPending} disabled={createGame.isPending || !name.trim()}>
          {createGame.isPending ? t('createGame.creating') : t('createGame.submit')}
        </Button>
      </div>
    </form>
  )
}
