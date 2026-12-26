import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Image as ImageIcon, X } from 'lucide-react'
import { Button, Label, Textarea } from '@/components'
import { Notice } from './Notice'
import { ActionBar } from './Screen'
import { pickMedia } from '@/platform/media'
import { preparePhoto } from '@/platform/photo'

export const MAX_MEDIA = 5

export interface MediaAnswerProps {
  initialNote?: string
  busy: boolean
  onSubmit: (files: File[], note: string) => void
}

function ImagePreview({ file }: { file: File }) {
  const preview = useCallback((node: HTMLImageElement | null) => {
    if (!node) return
    const url = URL.createObjectURL(file)
    node.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img ref={preview} alt="" className="h-full w-full object-cover" />
}

/** Camera, library, up to five items, an optional note. Mirrors the old SolveView. */
export function MediaAnswer({ busy, onSubmit, initialNote = '' }: MediaAnswerProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const [files, setFiles] = useState<File[]>([])
  const [note, setNote] = useState(initialNote)
  const [error, setError] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const locked = busy || preparing

  async function pick(source: 'camera' | 'library') {
    setError(null)
    try {
      const picked = await pickMedia({ source, kind: 'image', multiple: source === 'library' })
      if (picked.length === 0) return
      setPreparing(true)
      // One at a time: decoding several full-size photos together can exhaust a phone's memory.
      for (const file of picked.slice(0, MAX_MEDIA - files.length)) {
        const prepared = await preparePhoto(file)
        setFiles((current) => [...current, prepared].slice(0, MAX_MEDIA))
      }
    } catch (err) {
      const code = (err as { code?: string }).code
      setError(code === 'denied' ? t('join.cameraDisabled') : code === 'busy' ? t('solve.processingMedia') : t('common.unknownError'))
    } finally {
      setPreparing(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 max-md:mt-auto" data-testid="player-media-answer">
      <p className="text-base font-semibold">{t('solve.photoInstructions')}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="h-24 flex-col gap-2 rounded-xl border-2 bg-card px-3 text-base [&>svg]:size-7" disabled={locked || files.length >= MAX_MEDIA} onClick={() => void pick('camera')} data-testid="player-media-camera-btn">
          <Camera className="h-5 w-5" aria-hidden /> {t('solve.camera')}
        </Button>
        <Button type="button" variant="outline" className="h-24 flex-col gap-2 rounded-xl border-2 bg-card px-3 text-base [&>svg]:size-7" disabled={locked || files.length >= MAX_MEDIA} onClick={() => void pick('library')} data-testid="player-media-library-btn">
          <ImageIcon className="h-5 w-5" aria-hidden /> {t('solve.library')}
        </Button>
      </div>
      {error && <Notice tone="warning">{error}</Notice>}
      {files.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" aria-label={t('solve.photo')}>
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="relative aspect-square overflow-hidden rounded-xl border border-border bg-muted">
              {file.type.startsWith('image/') ? <ImagePreview file={file} /> : <span className="grid h-full place-items-center px-1 text-center text-xs text-muted-foreground">{file.name}</span>}
              <button type="button" className="absolute right-0 top-0 grid h-11 w-11 place-items-center [&>svg]:size-7 [&>svg]:rounded-full [&>svg]:border [&>svg]:border-border [&>svg]:bg-card [&>svg]:p-1.5" aria-label={`${t('solve.remove')} ${file.name}`} onClick={() => setFiles((c) => c.filter((_, j) => j !== i))}>
                <X aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-base text-muted-foreground" role="status">{preparing ? t('solve.processingMedia') : t('solve.mediaSelected', { count: files.length, max: MAX_MEDIA })}</p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="media-note" className="text-base">{t('solve.notesOptional')}</Label>
        <Textarea id="media-note" rows={2} className="rounded-xl bg-card text-base" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('solve.addNote')} />
      </div>
      <ActionBar>
        <Button type="button" disabled={locked || files.length === 0} onClick={() => onSubmit(files, note.trim())} data-testid="player-media-submit-btn">{t('challenge.send')}</Button>
      </ActionBar>
    </div>
  )
}
