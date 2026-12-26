import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LoadingState } from '@/components/feedback/LoadingState'
import { Screen } from '@/features/player/components/Screen'
import { RichContent } from '@/features/player/components/RichContent'
import { usePlayerDocuments } from '@/features/player/usePlayerDocuments'

/** One organizer document, read inline. Content ships with the list, so it also opens from the cache. */
export default function DocumentScreen() {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const { resourceId } = useParams()
  const documents = usePlayerDocuments()
  const resources = documents.data?.resources
  const resource = resources?.find((r) => r.id === resourceId && r.type === 'document')

  return (
    <Screen back={{ to: '/documents', label: t('documents.title') }}>
      {documents.isLoading && <LoadingState label={t('common.loading')} />}
      {documents.error && !resources && <ErrorState title={t('documents.loadFailed')} retryLabel={t('common.retry')} onRetry={() => void documents.refetch()} />}
      {resources && !resource && (
        <EmptyState scene="lost" title={t('documents.notFound')} data-testid="document-missing" />
      )}
      {resource && (
        <article data-testid="document-body">
          <h1 className="text-balance text-3xl font-bold leading-tight [overflow-wrap:anywhere]">{resource.name}</h1>
          <RichContent html={resource.content ?? ''} className="prose prose-lg mt-4 max-w-none text-foreground dark:prose-invert" />
        </article>
      )}
    </Screen>
  )
}
