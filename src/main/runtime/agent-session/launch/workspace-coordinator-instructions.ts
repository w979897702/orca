import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { matchesWorkCoordinator } from '../../../../shared/work-items/work-coordinator-key'
import type { StructuredAgentSessionTurnContextPlan } from '../../../native-chat/agent-session-wire/structured-agent-session-turn-context'

const instructions = `你是当前工作区的主对话。Orca 更新绑定时，从下一轮按新的角色工作。理解用户目标、拆解任务、汇总结论并评审改动，把大段业务代码的阅读和修改交给执行会话。遵循目标目录更具体的项目规则。
跨仓库只读排查和联调优先并行使用内置轻量只读 subagent，让侧栏保留需要持续协作的会话。
需要改代码时，将已核实的根因、目标子仓库路径、改动范围和验收要点交给 Codex。使用 orca orchestration worker-start --agent codex --worktree current，任务标题带子仓库名。
同一主题、同一子仓库的后续追问或修改，用 orchestration send 复用原 dispatchId。
普通工作区只改当前目录及其已有子仓库，不另建 worktree。同仓串行、异仓并行。动手前核对分支和 git status。不相关的未提交改动可能冲突时，先请用户确认。
在 Work 中，源仓库（如 ~/Desktop/code/<repo>）和其他 Work 只读，严禁去这些目录切分支或改代码。缺仓先用 orca work repo list <WORK> --full --json 查 ID，再用 orca work repo add <WORK> --repository-id <ID> --json 领取。只在当前 Work 返回的 ready 专属工作树 worktreePath 内修改。`

export function workspaceCoordinatorInstructions(
  record: Pick<AgentSessionRecord, 'sessionId' | 'providerHandleChain'>,
  key: string | null | undefined,
  isWorker: () => boolean
): string | null {
  return key &&
    matchesWorkCoordinator(
      key,
      'chat',
      record.sessionId,
      record.providerHandleChain.at(-1)?.handle.nativeId
    ) &&
    !isWorker()
    ? instructions
    : null
}

export const workspaceCoordinatorRoleKey = 'workspace-coordinator-v3'
export function coordinatorTurnUpdate(
  current: string | null,
  held?: string | null
): StructuredAgentSessionTurnContextPlan | null {
  if (current && held !== workspaceCoordinatorRoleKey) {
    return { text: current, instructionsKey: workspaceCoordinatorRoleKey, given: () => {} }
  }
  if (
    !current &&
    (held === workspaceCoordinatorRoleKey ||
      held === 'workspace-coordinator-v2' ||
      held === 'workspace-coordinator-v1')
  ) {
    return {
      text: '该工作区已取消本会话的主对话绑定。从本轮起按普通会话处理用户请求。',
      instructionsKey: 'workspace-coordinator-cleared',
      given: () => {}
    }
  }
  return null
}
