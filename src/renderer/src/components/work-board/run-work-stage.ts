import { boardRpc, type Item } from './work-board-rpc'
import { loadWorkChatSender, workSessionKey } from './work-board-session'
import type { Translate } from '@/i18n/use-translate'
import type { StagePanelContext } from './WorkBoardStagePanel'
import { releaseStageRequest } from '../../../../shared/work-items/release-workflow'
import type { WorkflowStageId } from '../../../../shared/work-items/workflow-stages'
export async function runWorkStage(
  item: Item,
  stage: WorkflowStageId,
  t: Translate,
  selectChat: StagePanelContext['selectChat'],
  refresh: () => Promise<void>
) {
  if (item.workflowPreset === 'release') {
    const { method, params } = releaseStageRequest(item, stage)
    const { session } = await boardRpc(method, params)
    selectChat(workSessionKey(session))
    return session
  }
  let context = await boardRpc('get', { id: item.id })
  const bound = context.item.orcaSessions?.find(
    (s) => workSessionKey(s) === context.item.orcaCoordinator
  )
  const { key, session } = bound
    ? { key: workSessionKey(bound), session: bound }
    : await boardRpc('openCoordinator', { id: item.id, presentation: 'background' })
  if (session?.kind !== 'chat') {
    throw new Error(
      t('workBoard.stages.chatRequired', 'Choose a native chat as the coordinator to run a stage.')
    )
  }
  selectChat(key)
  if (!item.orcaSessions?.some((s) => workSessionKey(s) === key)) {
    await refresh()
  }
  if (!bound) {
    context = await boardRpc('get', { id: item.id })
  }
  const { item: current } = context
  if (current.orcaCoordinator !== key) {
    throw new Error(
      t('workBoard.stages.coordinatorChanged', 'The coordinator changed. Run the stage again.')
    )
  }
  const sendMessage = await loadWorkChatSender()
  const previous = current.workflowStages[stage]
  const started = await boardRpc('stage.set', {
    id: item.id,
    stage,
    status: 'in_progress',
    incrementRunCount: true,
    ifStageUpdatedAt: item.workflowStages[stage]?.updatedAt ?? null
  })
  if (!started.stageInstruction) {
    throw new Error('未收到阶段指令，请检查任务中心服务版本。')
  }
  const outcome = await sendMessage(session.sessionId, started.stageInstruction)
  if (outcome === 'recorded') {
    return session
  }
  if (outcome === 'unconfirmed') {
    throw new Error(
      t(
        'workBoard.stages.unconfirmed',
        'Delivery is unconfirmed. Check the coordinator chat before retrying.'
      )
    )
  }
  try {
    await boardRpc('stage.set', {
      id: item.id,
      stage,
      status: previous?.status ?? 'idle',
      ifStageUpdatedAt: started.workflowStages[stage].updatedAt
    })
  } catch (error) {
    throw new Error(
      `${t('workBoard.stages.sendFailed', 'The stage instruction was not sent.')} ${String(error)}`
    )
  }
  throw new Error(t('workBoard.stages.sendFailed', 'The stage instruction was not sent.'))
}
