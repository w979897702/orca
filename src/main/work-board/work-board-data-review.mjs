import {
  prepareFactAudit,
  preparePreReviewRegression,
  releaseScope
} from './work-board-fact-audit.mjs'
import {
  normalizeVersionKey,
  releaseCalendarDay
} from '../../shared/work-items/release-calendar.ts'
import { daysSinceRelease, reviewWindowForDay } from '../../shared/work-items/data-review.ts'

import { workflowStageInstruction } from '../../shared/work-items/workflow-stages.ts'

const skill =
  '先读取并遵循 release-data-review Skill，按需联动 analysis-skill、query-skill 和 omini-ab。'

function summarize(item) {
  const delivery = item.deliverySummary ?? {}
  return {
    编号: item.identifier,
    标题: item.title,
    状态: item.status,
    需求摘要: item.description?.slice(0, 240),
    需求链接: [...new Set(item.description?.match(/https?:\/\/[^\s<>）)]+/g) ?? [])],
    埋点验收: delivery.trackingSummary,
    界面验收: delivery.uiSummary,
    评审: delivery.reviewSummary,
    PR: delivery.prUrls,
    风险: delivery.risks
  }
}

function context(calendar, version, today, window) {
  const entry = calendar.get().versions.find((v) => v.version === normalizeVersionKey(version))
  const days = daysSinceRelease(entry?.releaseDate, today)
  return [
    `目标版本：${entry?.label ?? version}；发版日：${entry?.releaseDate ?? '未登记'}；观察日期：${today}。`,
    `观察窗口：${window ? `T+${window.slice(1)}` : '手动观察'}。${Number.isFinite(days) && days >= 0 ? `已上线 ${days} 天。` : ''}`
  ].join('\n')
}

function prepareVersionDataReview(calendar, { label, works }, window, today) {
  return {
    instruction: [
      skill,
      context(calendar, label, today, window),
      '使用 release 模式，先按端输出核心指标基线，再逐项分析本版本需求的功能数据表现与归因。列出证据、观察局限和下一步动作。',
      '本版本需求与交付摘要：',
      JSON.stringify(works.map(summarize), null, 2)
    ].join('\n\n')
  }
}

export function prepareWorkDataReview(
  { workItems, calendar },
  { workId, today = releaseCalendarDay() }
) {
  const { item } = workItems.getItem(workId)
  return {
    workId: item.id,
    instruction: [
      skill,
      context(calendar, item.groupName || '未登记', today),
      '使用 work 模式，在当前 Work 分析本需求的曝光、渗透、转化和受影响指标，交代归因依据及下一步动作。',
      JSON.stringify(summarize(item), null, 2)
    ].join('\n\n')
  }
}

export function workBoardReviewActions({
  workItems,
  store,
  calendar,
  prefs,
  withItem,
  context: prepareContext
}) {
  const pending = new Map()
  async function send(workId, stage, instruction, dispatch, confirm) {
    const key = JSON.stringify([workId, stage])
    if (pending.has(key)) {
      return pending.get(key)
    }
    const result = dispatch(workId, instruction).then((session) => {
      confirm?.(session)
      return { workId, session }
    })
    pending.set(key, result)
    try {
      return await result
    } finally {
      pending.delete(key)
    }
  }

  function releaseItem({ label, release }, actor) {
    return (
      release ??
      workItems.createItem(
        {
          title: `${label} 版本总控`,
          groupName: label,
          workflowPreset: 'release',
          status: 'in_progress'
        },
        actor
      )
    )
  }

  function runRelease(input, stage, actor, dispatch, window) {
    const scope = releaseScope(workItems, input.version, input.target, stage)
    const { key, label, release } = scope
    if (window && !input.target) {
      const prior = prefs.getBoardPreferences().dataReviewDispatches[key]?.[window]
      // 历史分散 Work、已取消或已删除的总控不参与新投递。
      if (
        prior &&
        release?.id === prior.workId &&
        release.orcaCoordinator === `orca:chat:${prior.session?.sessionId}` &&
        ['in_progress', 'done'].includes(release.workflowStages[stage]?.status)
      ) {
        return { workId: release.id, session: prior.session }
      }
    }
    const { instruction } = window
      ? prepareVersionDataReview(calendar, scope, window, input.today)
      : stage === 'fact_audit'
        ? prepareFactAudit(store, scope)
        : preparePreReviewRegression(store, scope)
    let item = releaseItem(scope, actor)
    if (item.status !== 'in_progress') {
      item = workItems.updateItem(
        item.id,
        { status: 'in_progress', ifVersion: item.version },
        actor
      )
    }
    const previous = item.workflowStages[stage]?.updatedAt ?? null
    return send(
      item.id,
      stage,
      [workflowStageInstruction(item, stage), instruction].join('\n\n'),
      dispatch,
      (session) => {
        // 回执到达前，主控可能已经完成阶段。保留期间产生的新状态。
        const current = workItems.getItem(item.id).item
        if (
          current.workflowPreset !== 'release' ||
          ['done', 'canceled'].includes(current.status) ||
          normalizeVersionKey(current.groupName ?? '') !== key
        ) {
          return
        }
        if ((current.workflowStages[stage]?.updatedAt ?? null) === previous) {
          workItems.setStage(item.id, {
            stage,
            status: 'in_progress',
            incrementRunCount: true,
            ifStageUpdatedAt: previous
          })
        }
        if (window) {
          prefs.setDataReviewDispatch(label, window, item.id, session)
        }
      }
    )
  }
  return {
    async ensureRelease({ version }, actor) {
      const { id, created } = workItems.store.transaction(() => {
        const scope = releaseScope(workItems, version)
        return { id: releaseItem(scope, actor).id, created: !scope.release }
      })
      // 并发请求等首次准备完成后再读，复用时不改变已有工作区或阶段。
      return withItem(id, async () =>
        created ? (await prepareContext(id)).item : workItems.getItem(id).item
      )
    },
    async runDataReview(input, actor, dispatch) {
      const today = input.today ?? releaseCalendarDay()
      if (input.workId) {
        const { workId, instruction } = prepareWorkDataReview(
          { workItems, calendar },
          { ...input, today }
        )
        return send(workId, 'work', instruction, dispatch)
      }
      const key = normalizeVersionKey(input.version)
      const entry = calendar.get().versions.find((v) => v.version === key)
      const window = input.window ?? reviewWindowForDay(daysSinceRelease(entry?.releaseDate, today))
      return runRelease({ ...input, today }, `data_review_${window}`, actor, dispatch, window)
    },
    async runPreReviewRegression(input, actor, dispatch) {
      return runRelease(input, 'pre_review_regression', actor, dispatch)
    },
    async runFactAudit(input, actor, dispatch) {
      return runRelease(input, 'fact_audit', actor, dispatch)
    }
  }
}
