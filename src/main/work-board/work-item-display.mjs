function isRunning(thread) {
  return Boolean(
    thread &&
    !thread.archived &&
    thread.status === 'active' &&
    thread.nativeState?.runtime !== 'pending' &&
    !thread.activeFlags?.some(
      (flag) => flag === 'waitingOnApproval' || flag === 'waitingOnUserInput'
    )
  )
}

function hasPendingQuestion(item, thread, now) {
  if (!['in_progress', 'in_review'].includes(item.status) || !thread || thread.archived) {
    return false
  }
  if (thread.activeFlags?.includes('waitingOnUserInput')) {
    return true
  }
  const question = (
    item.pendingQuestions ?? (item.pendingQuestion ? [item.pendingQuestion] : [])
  ).find((entry) => entry.threadId === thread.id)
  const age = question ? now - Date.parse(question.checkedAt) : Number.NaN
  return Boolean(question?.count > 0 && age >= 0 && age <= 12_000)
}

// 展示投影不写回正式状态、版本或排序；服务端将同一批运行事实交给展示和状态同步。
export function projectWorkItems(
  items,
  threads,
  { includeThreads = false, now = Date.now(), orcaStates, orcaCoordinators } = {}
) {
  const byId = new Map(threads.map((thread) => [thread.id, thread]))
  const related = new Set()
  const projected = items.map((item) => {
    const coordinator = orcaCoordinators?.get(item.id)
    if (
      coordinator &&
      coordinator.key === item.orcaCoordinator &&
      coordinator.workspaceId === item.workspaceId
    ) {
      item = {
        ...item,
        orcaCoordinatorAgent: coordinator.agent,
        ...(coordinator.terminal ? { orcaCoordinatorTerminal: coordinator.terminal } : {})
      }
    }
    const ids = (
      item.execution?.bindings ?? (item.execution?.binding ? [item.execution.binding] : [])
    ).map((binding) => binding.threadId)
    const members = ids.map((id) => byId.get(id))
    for (const id of [...ids, ...(item.threadIds ?? [])]) {
      if (id) {
        related.add(id)
      }
    }
    const runningCount = members.filter(isRunning).length
    const pendingQuestionThreadIds = members
      .filter((thread) => hasPendingQuestion(item, thread, now))
      .map((thread) => thread.id)
    const pending = (thread) =>
      !thread ||
      thread.nativeState?.runtime === 'pending' ||
      !['active', 'idle'].includes(thread.status)
    const workspaceRunning =
      item.workspaceBinding === 'exclusive' ? orcaStates?.get(item.workspaceId) : undefined
    if (workspaceRunning !== undefined && !['done', 'canceled'].includes(item.status)) {
      let status = item.status
      if (workspaceRunning) {
        status = 'in_progress'
      } else if (
        ['in_progress', 'in_review'].includes(status) &&
        (workspaceRunning === false || pendingQuestionThreadIds.length)
      ) {
        status = 'in_review'
      }
      return {
        ...item,
        display: {
          status,
          runningCount: Number(workspaceRunning === true),
          pendingQuestionThreadIds,
          unavailableCount: Number(workspaceRunning === null),
          hasUnsyncedExecution: workspaceRunning === null
        }
      }
    }
    let status = item.status
    if (status === 'pending' && runningCount) {
      status = 'in_progress'
    } else if (['in_progress', 'in_review'].includes(status)) {
      status = pendingQuestionThreadIds.length || !runningCount ? 'in_review' : 'in_progress'
    }
    return {
      ...item,
      display: {
        status,
        // 已结束的 Work 保留原分组，关联会话仍可在后台运行。
        runningCount: workspaceRunning ? Math.max(1, runningCount) : runningCount,
        pendingQuestionThreadIds,
        unavailableCount: members.filter(
          (thread) => !thread || (!thread.archived && pending(thread))
        ).length,
        hasUnsyncedExecution: members.some((thread) => pending(thread) || thread.archived)
      }
    }
  })
  return {
    items: projected,
    ...(includeThreads
      ? {
          // 工作页面只需成员元数据；完整用量仍随会话分页原样返回。
          threads: threads
            .filter((thread) => related.has(thread.id))
            .map(({ usage: _usage, ...thread }) => thread)
        }
      : {})
  }
}
