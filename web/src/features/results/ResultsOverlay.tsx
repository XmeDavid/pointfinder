import { useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Download } from 'lucide-react'
import { useWorkspaceStore } from '@/stores/workspace'
import { exportFile } from '@/lib/exportFile'
import { csvRow } from '@/lib/csv'
import { useLeaderboard, useResultsExport } from '@/hooks/queries/useMonitoring'
import { useGame } from '@/hooks/queries/useGames'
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
  const { data: game } = useGame(gameId)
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
      className="covers-map absolute bottom-14 left-0 right-0 top-[var(--workspace-top)] z-20 flex flex-col overflow-hidden rounded-none md:bottom-3 md:left-3 md:right-3 md:rounded-lg"
      data-testid="results-overlay"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 border-b border-border px-2 py-1.5 md:px-3">
        {/* Results belong to Monitor (OW-32): the way back sits first. */}
        <Button variant="ghost" className="h-11 px-2" onClick={() => setMode('command')} data-testid="results-back-to-monitor">
          <ArrowLeft size={16} aria-hidden />
          {t('workspace.backToMonitor')}
        </Button>
        <Tabs className="max-sm:w-full" value={activeTab} onValueChange={(value) => setActiveTab(value as ResultsTab)}>
          <TabsList className="h-11 max-sm:w-full">
            {tabs.map((key) => <TabsTrigger key={key} value={key} data-testid={`tab-${key}`} className="h-full max-sm:min-w-0 max-sm:flex-1 max-sm:px-1">{t(`results.tabs.${key}`)}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:p-6">
        <div className="mx-auto max-w-4xl space-y-3">
          <h2 className="font-display text-2xl font-bold">{t(game?.status === 'live' ? 'results.soFar' : 'command.stats.results')}</h2>
          {activeTab === 'standings' && <Standings gameId={gameId} />}
          {activeTab === 'breakdown' && <TeamBreakdown gameId={gameId} />}
          {activeTab === 'statistics' && <GameStatistics gameId={gameId} />}
        </div>
      </div>

      <div role="group" aria-label={t('results.export')} className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-border p-2 lg:absolute lg:right-1 lg:top-0 lg:border-0">
        <Download size={16} className="mx-1 shrink-0 text-muted-foreground" aria-hidden />
        <ExportButton testId="export-csv" disabled={!leaderboard} onClick={exportStandings}>{t('results.exportCsv')}</ExportButton>
        <ExportButton testId="export-detailed" disabled={!resultsExport} onClick={exportDetailed}>{t('results.exportDetailed')}</ExportButton>
        <ExportButton testId="export-audit" onClick={exportAuditLog}>{t('results.auditLog')}</ExportButton>
      </div>
    </OverlayPanel>
  )
}

function ExportButton({ testId, disabled, onClick, children }: { testId: string; disabled?: boolean; onClick: () => void; children: string }) {
  return (
    <Button type="button" variant="outline" className="h-11 px-2.5 text-xs md:h-9 md:text-sm" disabled={disabled} onClick={onClick} data-testid={testId}>
      {children}
    </Button>
  )
}
