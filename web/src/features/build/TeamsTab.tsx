import { ListDetailLayout } from '@/components/layout/ListDetailLayout'
import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useTeams } from '@/hooks/queries/useTeams'
import { useWorkspaceStore } from '@/stores/workspace'
import { ContentList, ContentRow } from './ContentList'
import { TeamDetail } from './TeamDetail'

interface TeamsTabProps {
  gameId: string
  newAction?: ReactNode
}

export function TeamsTab({ gameId, newAction }: TeamsTabProps) {
  const { t } = useTranslation()
  const { data: teams = [], isLoading, isError, refetch } = useTeams(gameId)

  const selectedTeamId = useWorkspaceStore((s) => s.selectedTeamId)
  const selectTeam = useWorkspaceStore((s) => s.selectTeam)

  const sortedTeams = useMemo(
    () => [...teams].sort((a, b) => a.name.localeCompare(b.name)),
    [teams],
  )

  return (
    <ListDetailLayout
      data-testid="teams-tab"
      heading={teams.length > 0 ? t('build.list.teams', { count: teams.length }) : t('build.drawer.teams')}
      action={newAction}
      selected={!!selectedTeamId}
      onBack={() => selectTeam(null)}
      backLabel={t('build.panel.back', { section: t('build.drawer.teams') })}
      list={
        <ContentList
          loading={isLoading}
          failed={isError}
          onRetry={() => void refetch()}
          empty={sortedTeams.length === 0 && t('build.noTeamsYet')}
          emptyHint={t('build.list.teamsHint')}
        >
          {sortedTeams.map((team) => (
            <ContentRow
              key={team.id}
              data-testid={`team-item-${team.id}`}
              selected={selectedTeamId === team.id}
              onSelect={() => selectTeam(team.id)}
              lead={<span className="h-7 w-7 rounded-full border-2 border-card shadow-panel" style={{ backgroundColor: team.color }} aria-hidden />}
              title={team.name}
              meta={<>{t('build.list.joinCode')} <span className="font-mono text-foreground">{team.joinCode}</span></>}
            />
          ))}
        </ContentList>
      }
    >
      {selectedTeamId && <TeamDetail teamId={selectedTeamId} gameId={gameId} />}
    </ListDetailLayout>
  )
}
