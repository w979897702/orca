import {
  prepareFactAudit,
  preparePreReviewRegression,
  regressionSuffix
} from './work-board-fact-audit.mjs'
import {
  normalizeVersionKey,
  releaseCalendarDay,
  releaseVersionLabel
} from '../../shared/work-items/release-calendar.ts'
import {
  DATA_REVIEW_TITLE_SUFFIX,
  daysSinceRelease,
  pendingDataReviews
} from '../../shared/work-items/data-review.ts'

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

export function prepareVersionDataReview(
  { workItems, calendar, store },
  { version, window, today = releaseCalendarDay() },
  actor
) {
  const key = normalizeVersionKey(version)
  const label = releaseVersionLabel(version)
  if (!key || !label) {
    throw new Error('请输入有效版本号')
  }
  const related = workItems
    .getSnapshot()
    .items.filter(
      (item) => item.status !== 'canceled' && normalizeVersionKey(item.groupName ?? '') === key
    )
  let review = related.find((item) => {
    if (
      item.title !== item.groupName + DATA_REVIEW_TITLE_SUFFIX ||
      item.workflowPreset !== 'quick_fix'
    ) {
      return false
    }
    if (!item.workspaceId) {
      return true
    }
    const workspace = store.getWorkspace(item.workspaceId)
    return (
      item.workspaceBinding === 'exclusive' &&
      workspace?.branchName &&
      !workspace.repositories.length
    )
  })
  if (!review) {
    review = workItems.createItem(
      {
        title: label + DATA_REVIEW_TITLE_SUFFIX,
        groupName: label,
        workflowPreset: 'quick_fix',
        status: 'in_progress'
      },
      actor
    )
  } else if (review.status !== 'in_progress') {
    review = workItems.updateItem(
      review.id,
      { status: 'in_progress', ifVersion: review.version },
      actor
    )
  }
  const works = related.filter(
    (item) =>
      item.id !== review.id &&
      item.title !== item.groupName + regressionSuffix &&
      item.title !== `${item.groupName} 版本 Fact 核对`
  )
  return {
    workId: review.id,
    instruction: [
      skill,
      context(calendar, version, today, window),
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

export function workBoardReviewActions({ workItems, store, calendar, prefs }) {
  const pending = new Map()
  async function send(identity, workId, instruction, dispatch, confirm) {
    const key = JSON.stringify(identity)
    if (pending.has(key)) {
      return pending.get(key)
    }
    const result = dispatch(workId, instruction).then((session) => {
      if (confirm) {
        confirm(session)
      }
      return { workId, session }
    })
    pending.set(key, result)
    try {
      return await result
    } finally {
      pending.delete(key)
    }
  }
  return {
    async runDataReview(input, actor, dispatch) {
      const today = input.today ?? releaseCalendarDay()
      const { dataReviewAcks, dataReviewDispatches } = prefs.getBoardPreferences()
      const key = input.version && normalizeVersionKey(input.version)
      const window =
        input.version &&
        (input.window ??
          pendingDataReviews(
            calendar.get().versions,
            dataReviewAcks,
            today,
            dataReviewDispatches
          ).find((v) => v.version === normalizeVersionKey(input.version))?.window)
      if (key && window) {
        const prior = dataReviewDispatches[key]?.[window]
        if (prior) {
          workItems.getItem(prior.workId)
          return { workId: prior.workId, session: prior.session }
        }
        if (dataReviewAcks[key]?.[window]) {
          throw new Error('本次观察已确认，请刷新任务中心')
        }
      }
      const { workId, instruction } = input.workId
        ? prepareWorkDataReview({ workItems, calendar }, { ...input, today })
        : prepareVersionDataReview(
            { workItems, calendar, store },
            { ...input, today, window },
            actor
          )
      return send(
        ['review', workId, window],
        workId,
        instruction,
        dispatch,
        window && ((session) => prefs.setDataReviewDispatch(input.version, window, workId, session))
      )
    },
    async runPreReviewRegression({ version }, actor, dispatch) {
      const { workId, instruction } = preparePreReviewRegression(
        { workItems, store },
        version,
        actor
      )
      return send(['regression', workId], workId, instruction, dispatch)
    },
    async runFactAudit({ version }, actor, dispatch) {
      const { workId, instruction } = prepareFactAudit({ workItems, store }, version, actor)
      return send(['audit', workId], workId, instruction, dispatch)
    }
  }
}
