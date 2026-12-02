import { useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { useWorkspaceStore } from '@/stores/workspace'
import { exportFile } from '@/lib/exportFile'
import { csvRow } from '@/lib/csv'
import { useLeaderboard, useResultsExport } from '@/hooks/queries/useMonitoring'
import { monitoringApi } from '@/lib/api/monitoring'
import Standings from './Standings'
import TeamBreakdown from './TeamBreakdown'
import GameStatistics from './GameStatistics'
import { rankStandings } from './rankStandings'
import { OverlayPanel } from '@/components/layout/OverlayPanel'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

type ResultsTab = 'standings' | 'breakdown' | 'statistics'

const tabs: ResultsTab[] = ['standings', 'breakdown', 'statistics']

interface Props {
  gameId: string
}

export default function ResultsOverlay({ gameId }: Props) {
  const { t } = useTranslation()
  const setMode = useWorkspaceStore((s) => s.setMode)
  const [activeTab, setActiveTab] = useState<ResultsTab>('standings')
  const { data: leaderboard } = useLeaderboard(gameId)
  const { data: resultsExport } = useResultsExport(gameId)

  const exportStandings = useCallback(() => {
    if (!leaderboard) return

    const header = csvRow([t('results.provisionalRank'), t('common.team'), t('results.score'), t('teamDetail.completedChallenges')])
    const rows = rankStandings(leaderboard)
      .map(team => csvRow([team.rank, team.teamName, team.points, team.completedChallenges]))
      .join('\n')

    exportFile(new Blob([header + '\n' + rows], { type: 'text/csv' }), 'standings.csv')
  }, [leaderboard, t])

  const exportDetailed = useCallback(() => {
    if (!resultsExport) return

    const { challenges, teams } = resultsExport
    const header = csvRow([t('common.team'), ...challenges.map(challenge => challenge.title), t('results.totalPoints')])
    const rows = teams
      .map((team) => {
        const pointsPerChallenge = challenges.map(
          (ch) => team.challengePoints[ch.id] ?? 0,
        )
        return csvRow([team.teamName, ...pointsPerChallenge, team.totalPoints])
      })
      .join('\n')
    const maxRow = csvRow([
      t('results.maxPoints'),
      ...challenges.map((c) => c.maxPoints),
      challenges.reduce((sum, challenge) => sum + challenge.maxPoints, 0),
    ])

    exportFile(
      new Blob([header, '\n', rows, '\n', maxRow, '\n'], { type: 'text/csv' }),
      'detailed-results.csv',
    )
  }, [resultsExport, t])

  const exportAuditLog = useCallback(async () => {
    try {
      const blob = await monitoringApi.exportAuditLog(gameId, { format: 'csv' })
      exportFile(blob, 'audit-log.csv')
    } catch {
      // Errors are surfaced by the API layer; no-op here
    }
  }, [gameId])

  return (
    <OverlayPanel
      padding="none"
      className="absolute bottom-14 left-0 right-0 top-12 z-20 flex flex-col overflow-hidden rounded-none md:bottom-3 md:left-3 md:right-3 md:top-14 md:rounded-lg"
      data-testid="results-overlay"
    >
      {/* Tab bar */}
      <div className="flex flex-wrap items-center gap-2 px-3 md:px-6 py-2 md:py-3 border-b border-border/50">
        {/* Results belong to Monitor (OW-32): the way back sits first. */}
        <Button
          variant="ghost"
          size="sm"
          className="min-h-11"
          onClick={() => setMode('command')}
          data-testid="results-back-to-monitor"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {t('workspace.backToMonitor')}
        </Button>
        {/* Tab pills */}
        <Tabs value={activeTab} onValueChange={(value) => setActiveTab(value as ResultsTab)}>
          <TabsList>
            {tabs.map((key) => <TabsTrigger key={key} value={key} data-testid={`tab-${key}`}>{t(`results.tabs.${key}`)}</TabsTrigger>)}
          </TabsList>
        </Tabs>

        <div className="flex-1" />

        {/* Export buttons */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
          <Button
            onClick={exportStandings}
            disabled={!leaderboard}
            data-testid="export-csv"
            variant="secondary"
            size="sm"
          >
            {t('results.exportCsv')}
          </Button>
          <Button
            onClick={exportDetailed}
            disabled={!resultsExport}
            data-testid="export-detailed"
            variant="secondary"
            size="sm"
          >
            {t('results.exportDetailed')}
          </Button>
          <Button
            onClick={exportAuditLog}
            data-testid="export-audit"
            size="sm"
          >
            {t('results.auditLog')}
          </Button>
        </div>
      </div>

      {/* Content area */}
      <div className="flex-1 overflow-y-auto p-3 md:p-6">
        {activeTab === 'standings' && <Standings gameId={gameId} />}
        {activeTab === 'breakdown' && <TeamBreakdown gameId={gameId} />}
        {activeTab === 'statistics' && <GameStatistics gameId={gameId} />}
      </div>
    </OverlayPanel>
  )
}
