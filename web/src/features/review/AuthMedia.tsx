import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import apiClient from '@/lib/api/client'
import { Spinner } from '@/components/feedback/Spinner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { isVideoUrl } from './media'

/**
 * OW-22: inline previews ask for the server-generated thumbnail of an
 * organizer-readable photo; the server answers with the original when no
 * thumbnail exists. Videos and other paths load as they are.
 */
function previewPath(apiPath: string): string {
  return !isVideoUrl(apiPath) && /^\/games\/[^/]+\/files\/[^/]+$/.test(apiPath) ? `${apiPath}/thumbnail` : apiPath
}

/** A photo or video that needs the signed-in session to load. */
export function AuthMedia({ url, alt, className, preview = false }: { url: string; alt: string; className?: string; preview?: boolean }) {
  const { t } = useTranslation()
  const [attempt, setAttempt] = useState(0)
  const request = `${url}:${preview}:${attempt}`
  const [loaded, setLoaded] = useState<{ request: string; blobUrl?: string }>()
  const current = loaded?.request === request ? loaded : undefined

  useEffect(() => {
    let blobUrl: string | undefined
    let cancelled = false
    // Backend stores URLs like "/api/games/{id}/files/name.jpg" but
    // apiClient already has baseURL="/api", so strip the prefix.
    const apiPath = url.startsWith('/api') ? url.slice(4) : url
    apiClient
      .get(preview ? previewPath(apiPath) : apiPath, { responseType: 'blob' })
      .then(({ data }) => {
        if (cancelled) return
        blobUrl = URL.createObjectURL(data)
        setLoaded({ request, blobUrl })
      })
      .catch(() => {
        if (!cancelled) setLoaded({ request })
      })
    return () => {
      cancelled = true
      if (blobUrl) URL.revokeObjectURL(blobUrl)
    }
  }, [url, preview, request])

  if (!current) return <div className="grid h-56 w-full place-items-center"><Spinner /></div>
  if (!current.blobUrl) {
    return (
      <div role="alert" className="flex h-56 w-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        {t('review.fileError')}
        <Button type="button" variant="outline" className="h-11 md:h-10" onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button>
      </div>
    )
  }
  return isVideoUrl(url)
    ? <video src={current.blobUrl} controls className={cn('max-w-full', className)} data-testid="submission-video" />
    : <img src={current.blobUrl} alt={alt} className={cn('object-contain', className)} data-testid="submission-image" />
}
