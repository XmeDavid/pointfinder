import { ListDetailLayout } from '@/components/layout/ListDetailLayout'
import { useState, useMemo, type ReactNode } from 'react'
import { Puzzle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useChallenges } from '@/hooks/queries/useChallenges'
import { useAssignments } from '@/hooks/queries/useAssignments'
import { useTeams } from '@/hooks/queries/useTeams'
import { useBases } from '@/hooks/queries/useBases'
import { useWorkspaceStore } from '@/stores/workspace'
import { SearchInput } from '@/components/data/SearchInput'
import { QuickFilters } from '@/components/data/QuickFilters'
import { useTags } from '@/hooks/queries/useTags'
import { ChallengeDetail } from './ChallengeDetail'
import { ContentList, ContentRow } from './ContentList'
import type { Challenge, Assignment, Base, Team } from '@/types/v2'


function ChallengeRow({ challenge, selected, onSelect, assignments, bases, teams }: {
  challenge: Challenge
  selected: boolean
  onSelect: () => void
  assignments: Assignment[]
  bases: Base[]
  teams: Team[]
}) {
  const { t } = useTranslation()
  const own = assignments.filter((a) => a.challengeId === challenge.id)
  const baseIds = new Set(own.map((a) => a.baseId))
  if (challenge.fixedBaseId) baseIds.add(challenge.fixedBaseId)
  const places = bases.filter((b) => baseIds.has(b.id))
  const forEveryone = own.length === 0 || own.some((a) => !a.teamId)
  const ownTeams = teams.filter((team) => own.some((a) => a.teamId === team.id))
  // Only a location-bound challenge must have a place; the others are dealt out at the start.
  const missing = places.length === 0 && challenge.locationBound

  return (
    <ContentRow
      data-testid={`challenge-item-${challenge.id}`}
      selected={selected}
      onSelect={onSelect}
      lead={
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Puzzle className="h-4.5 w-4.5" aria-hidden />
        </span>
      }
      title={challenge.title}
      trailing={<span className="text-sm font-semibold tabular-nums text-foreground">{t('build.assignments.pickerPoints', { count: challenge.points })}</span>}
      missing={missing ? t('build.list.noBase') : undefined}
      meta={
        <>
          <span>{t(`build.answerType.${challenge.answerType}`)}</span>
          {places.length > 0 && <span className="min-w-0 truncate">· {places.map((b) => b.name).join(', ')}</span>}
          {places.length === 0 && !missing && <span>· {t('build.list.noBase')}</span>}
          {!forEveryone && (
            <span className="inline-flex items-center gap-1" title={ownTeams.map((team) => team.name).join(', ')}>
              ·
              {ownTeams.slice(0, 6).map((team) => (
                <span key={team.id} className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: team.color }} aria-hidden />
              ))}
              {t('build.list.teams', { count: ownTeams.length })}
            </span>
          )}
        </>
      }
    />
  )
}

interface ChallengesTabProps {
  gameId: string
  newAction?: ReactNode
}

export function ChallengesTab({ gameId, newAction }: ChallengesTabProps) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')

  const {
    data: challenges = [],
    isLoading,
    isError,
    refetch,
  } = useChallenges(gameId)
  const { data: assignments = [] } = useAssignments(gameId)
  const { data: teams = [] } = useTeams(gameId)
  const { data: bases = [] } = useBases(gameId)

  const originBase = useWorkspaceStore(s=>s.challengeOriginBaseId)
  const selectBase = useWorkspaceStore(s=>s.selectBase)
  const selectedChallengeId = useWorkspaceStore((s) => s.selectedChallengeId)
  const selectChallenge = useWorkspaceStore((s) => s.selectChallenge)

  const { data: tags = [] } = useTags(gameId)
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const tagOptions = useMemo(() => tags.map((tag) => ({ id: tag.id, label: tag.label, color: tag.color })), [tags])
  // A chosen tag that was deleted stops filtering instead of emptying the list.
  const activeTags = useMemo(() => tagFilter.filter((id) => tags.some((tag) => tag.id === id)), [tagFilter, tags])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return challenges.filter((c) => {
      if (q && !c.title.toLowerCase().includes(q) && !c.description.toLowerCase().includes(q)) return false
      if (activeTags.length > 0 && !activeTags.some((id) => c.tagIds?.includes(id))) return false
      return true
    })
  }, [challenges, search, activeTags])

  const originName = bases.find((b) => b.id === originBase)?.name
  return (
    <ListDetailLayout
      data-testid="challenges-tab"
      heading={challenges.length > 0 ? t('build.baseSubtitle.challenges', { count: challenges.length }) : t('build.drawer.challenges')}
      action={newAction}
      selected={!!selectedChallengeId}
      onBack={() => (originBase ? selectBase(originBase) : selectChallenge(null))}
      backLabel={t('build.panel.back', { section: originName ?? t('build.drawer.challenges') })}
      list={
        <>
          <div className="shrink-0 border-b border-border p-3">
            <SearchInput value={search} onChange={setSearch} placeholder={t('build.searchChallenges')} />
            <QuickFilters
              className="mt-2"
              groups={[{ id: 'tag', label: t('build.filters.tags'), mode: 'multi', options: tagOptions, value: activeTags, onChange: setTagFilter }]}
            />
          </div>
          <ContentList
            loading={isLoading}
            failed={isError}
            onRetry={() => void refetch()}
            empty={filtered.length === 0 && t(challenges.length === 0 ? 'build.noChallengesYet' : activeTags.length > 0 ? 'challenges.noResults' : 'build.searchChallengesEmpty')}
            emptyHint={challenges.length === 0 ? t('build.list.challengesHint') : undefined}
          >
            {filtered.map((challenge) => (
              <ChallengeRow
                key={challenge.id}
                challenge={challenge}
                selected={selectedChallengeId === challenge.id}
                onSelect={() => selectChallenge(challenge.id)}
                assignments={assignments}
                bases={bases}
                teams={teams}
              />
            ))}
          </ContentList>
        </>
      }
    >
      {selectedChallengeId && <ChallengeDetail challengeId={selectedChallengeId} gameId={gameId} />}
    </ListDetailLayout>
  )
}
