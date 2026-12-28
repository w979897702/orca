import { Text, View } from 'react-native'
import type { WorkflowStageId } from '../../../src/shared/work-items/workflow-stages'
import { defaultCrossReviewMode } from '../../../src/shared/work-items/workflow-preset'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useUiStyles } from '../ui/theme/ui-theme'
import { openWorkBoardLink } from './open-work-board-link'
import { workBoardStylesSheet } from './work-board-styles'
import type { MobileWorkBoardItem } from './work-board-model'
import { workReviewLabels, workStageLabels } from './work-board-workflow'
import { deliveryVerdicts, shortLinkLabel } from './MobileWorkBoardDeliverySummary'

export function MobileWorkBoardStageSummary({
  item,
  stage,
  onError
}: {
  item: MobileWorkBoardItem
  stage: WorkflowStageId
  onError: (message: string) => void
}) {
  const t = useMobileTranslation()
  const styles = useUiStyles(workBoardStylesSheet)
  const context = item.stageContext
  const summary = item.deliverySummary
  const preset = item.workflowPreset ?? 'standard'
  const links =
    stage === 'review_deliver'
      ? summary?.prUrls?.map((url) => ({ name: url, url }))
      : stage === 'prd_design_review' ||
          stage === 'tech_design' ||
          stage === 'feature_test' ||
          stage === 'tracking_review' ||
          stage === 'tracking_implement'
        ? context?.resources
        : undefined
  const repositories = item.repos.map((name) => {
    const status = item.modifiedRepos?.includes(name)
      ? t('workBoard.native.dirtyGit', 'Uncommitted or unpushed changes')
      : item.cleanRepos?.includes(name)
        ? t('workBoard.native.clean', 'Clean')
        : t('workBoard.native.unknownGit', 'Git status pending')
    return name + ' · ' + status
  })
  const repos = repositories.length
    ? repositories.join('\n')
    : t('workBoard.detail.noRepos', 'No repositories')
  const tracking = t(
    'workBoard.panel.trackingHint',
    'Check event names, fields, timing, duplicates and missing events.'
  )
  function simulators() {
    if (
      item.deliveryScope === 'custom' &&
      !item.repos.some((name) => name.toLowerCase() === 'mobile')
    ) {
      return []
    }
    return [
      context?.androidSimulator &&
        t('workBoard.panel.simulator', '{{platform}} simulator · {{name}}', {
          platform: 'Android',
          name: context.androidSimulator
        }),
      context?.iosSimulator &&
        t('workBoard.panel.simulator', '{{platform}} simulator · {{name}}', {
          platform: 'iOS',
          name: context.iosSimulator
        }),
      context &&
        !context.androidSimulator &&
        !context.iosSimulator &&
        t('workBoard.panel.noDevices', 'No simulator linked yet.')
    ]
  }
  function lines() {
    switch (stage) {
      case 'fact_audit':
        if (preset === 'standard') {
          return [
            t(
              'workBoard.panel.workFactHint',
              'Compare Android and iOS for this request, check both against FACT and back, and verify the release notes.'
            )
          ]
        }
        return [`${t('workBoard.calendar.runFactAudit', 'FACT audit')} · mobile-fact-audit`]
      case 'pre_review_regression':
        return ['release-pre-review-regression · Android / iOS Release', ...simulators()]
      case 'data_review_t1':
      case 'data_review_t3':
      case 'data_review_t7':
        return [`${t('workBoard.calendar.dataReview', 'Data review')} · release-data-review`]
      case 'prd_design_review':
        return [
          context?.description || item.title,
          t(
            'workBoard.panel.prdHint',
            'Use review-prd to check requirements, designs and acceptance criteria.'
          ),
          context && !links?.length && t('workBoard.panel.noLinks', 'No PRD or Figma links yet.')
        ]
      case 'tracking_review':
        return [
          tracking,
          context && !links?.length && t('workBoard.panel.noLinks', 'No PRD or Figma links yet.')
        ]
      case 'tech_design':
        return [
          context?.description || item.title,
          item.todoCount !== undefined &&
            t('workBoard.native.openTodos', 'To-dos {{count}}', { count: item.todoCount }),
          item.repos.join(' · ') || t('workBoard.detail.noRepos', 'No repositories')
        ]
      case 'tracking_implement':
      case 'implement':
        return [repos]
      case 'feature_test':
        return [
          ...(item.deliveryScope === 'server' ? [] : simulators()),
          repos,
          item.deliveryScope === 'custom'
            ? t(
                'workBoard.panel.verifyHint',
                'Run project checks and verify the changed flow from its entry point.'
              )
            : t(
                'workBoard.panel.featureTestHint',
                'Verify core flows, edge cases and regressions in PPE. Record the build and results.'
              )
        ]
      case 'ui_acceptance':
        return [
          ...simulators(),
          summary?.uiSummary ||
            t('workBoard.panel.uiHint', 'Check layout, copy and interactions against the design.')
        ]
      case 'tracking_verify':
        return [summary?.trackingSummary || tracking, repos]
      case 'verify':
        return [
          t(
            'workBoard.panel.verifyHint',
            'Run project checks and verify the changed flow from its entry point.'
          ),
          repos
        ]
      case 'review_deliver': {
        const mode = item.crossReviewMode ?? defaultCrossReviewMode(preset)
        const policy =
          mode === 'auto'
            ? t('workBoard.native.crossReviewAuto', 'As needed (≥500 lines)')
            : workReviewLabels(t)[mode]
        return [
          t('workBoard.delivery.review', 'Cross-review') +
            ' · ' +
            policy +
            ' · ' +
            deliveryVerdicts(t)[summary?.reviewStatus ?? 'pending'],
          summary?.reviewSummary,
          summary?.risks?.length &&
            t('workBoard.delivery.risks', 'Risks') + ' · ' + summary.risks.join(' · ')
        ]
      }
    }
  }
  return (
    <>
      <Text style={styles.bannerTitle}>{workStageLabels(t, preset)[stage]}</Text>
      {[
        ...new Set(lines().filter((line): line is string => typeof line === 'string' && !!line))
      ].map((line) => (
        <Text
          key={line}
          numberOfLines={line === context?.description ? 2 : undefined}
          style={styles.deliveryText}
        >
          {line}
        </Text>
      ))}
      {!!links?.length && (
        <View style={styles.formChips}>
          {links.map(({ name, url }) => (
            <Text
              key={url}
              accessibilityRole="link"
              style={styles.deliveryLink}
              onPress={() => void openWorkBoardLink(url, t, onError)}
            >
              {name === '飞书文档'
                ? t('workBoard.intake.feishu', 'Feishu document')
                : name === 'Figma 设计稿'
                  ? t('workBoard.intake.figma', 'Figma design')
                  : name === url
                    ? shortLinkLabel(url)
                    : name}
            </Text>
          ))}
        </View>
      )}
    </>
  )
}
