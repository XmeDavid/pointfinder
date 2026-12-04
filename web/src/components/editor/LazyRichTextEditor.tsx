import { lazy, Suspense, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadingState } from '@/components/feedback/LoadingState'

const Editor = lazy(() => import('./RichTextEditor').then(({ RichTextEditor }) => ({ default: RichTextEditor })))

export function LazyRichTextEditor(props: ComponentProps<typeof Editor>) {
  const { t } = useTranslation()
  return <Suspense fallback={<LoadingState label={t('common.loading')} />}><Editor {...props} /></Suspense>
}
