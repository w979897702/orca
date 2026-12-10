import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Input } from '@/components/ui/input'
import { BoardDialog } from './work-board-actions'
import type { BoardData } from './use-work-board-data'
import { WorkBoardRepositoriesView } from './WorkBoardRepositoriesView'
import { WorkBoardWorkspacesView } from './WorkBoardEnvironment'

export function WorkBoardDirectoryDialog({
  directory,
  data,
  refresh,
  close
}: {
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
