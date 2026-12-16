import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { trackBoardUsage } from './work-board-rpc'
import { Input } from '@/components/ui/input'
import { BoardDialog } from './work-board-actions'
import type { BoardData } from './use-work-board-data'
import { WorkBoardRepositoriesView } from './WorkBoardRepositoriesView'
import { WorkBoardWorkspacesView } from './WorkBoardEnvironment'

export function WorkBoardDirectoryDialog({
  directory,
  setDirectory,
  data,
  refresh,
  close
}: {
  setDirectory: (kind: 'repositories' | 'workspaces') => void
  directory: 'repositories' | 'workspaces'
  data: BoardData
  refresh: () => Promise<void>
  close: () => void
}) {
  const t = useTranslate()
  const [directoryQuery, setDirectoryQuery] = useState('')
  return (
    <BoardDialog
      width="calendar"
      title={
        directory === 'repositories'
          ? t('workBoard.native.repoDirectory', 'Repository directory')
          : t('workBoard.native.workspaceDirectory', 'Workspace management')
      }
      close={close}
    >
      <Tabs
        value={directory}
        onValueChange={(value) => {
          const repos = value === 'repositories'
          if (repos) {
            trackBoardUsage('repos')
          }
          setDirectoryQuery('')
          setDirectory(repos ? 'repositories' : 'workspaces')
        }}
      >
        <TabsList size="segmented">
          <TabsTrigger value="workspaces">
            {t('workFirst.directories', 'Working directories')}
          </TabsTrigger>
          <TabsTrigger value="repositories">
            {t('workBoard.native.repoDirectory', 'Repository directory')}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <Input
        density="compact"
        aria-label={t('workBoard.native.search', 'Search')}
        placeholder={t('workBoard.native.search', 'Search')}
        value={directoryQuery}
        onChange={(e) => setDirectoryQuery(e.target.value)}
      />
      {directory === 'repositories' ? (
        <WorkBoardRepositoriesView repos={data.repos} query={directoryQuery} refresh={refresh} />
      ) : (
        <WorkBoardWorkspacesView data={data} query={directoryQuery} refresh={refresh} />
      )}
    </BoardDialog>
  )
}
