import { workRunning } from './work-theme'
import type { MobileWorkBoardStatus } from './work-board-model'
import type { StatusLabelTone } from '../ui/components/Badge'
import { useSyncExternalStore } from 'react'
import { StyleSheet } from 'react-native'
import { uiStyleSheet, useUiStyles } from '../ui/theme/ui-theme'
import { radius, space, hitTarget, borderWidth } from '../ui/theme/tokens'
import { textVariants } from '../ui/theme/typography'

export const workBoardStylesSheet = uiStyleSheet(({ colors, scheme }) => ({
  rowPressed: { backgroundColor: colors.fillPressed },
  staticSpinner: {
    width: 12,
    height: 12,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: workRunning[scheme],
    borderRightColor: colors.card
  },
  badgeAnchor: { position: 'absolute', top: 0, left: 0 },
  formError: { ...textVariants.footnote, color: colors.dangerText },
  sheetTitle: { ...textVariants.title, color: colors.foreground },
  calendarCard: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[2] },
  actionInsets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[2],
    padding: space[3]
  },
  inlineReleaseRow: { width: '100%' },
  sessionActions: { marginHorizontal: -space[4], gap: space[3] },
  sectionBleed: { marginHorizontal: -space[4] },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    paddingBottom: space[2]
  },
  screen: { flex: 1, backgroundColor: colors.backgroundGrouped },
  body: { flex: 1, minHeight: 0 },
  flex: { flex: 1, minWidth: 0 },
  controls: { paddingHorizontal: space[4], paddingTop: space[1], gap: 0 },
  toolbar: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  statusRow: { flexDirection: 'row', gap: 0, alignItems: 'center' },
  groupStrip: { gap: space[2], alignItems: 'center' },
  filterTouch: { minHeight: hitTarget, minWidth: hitTarget, justifyContent: 'center' },
  filterChip: {
    minHeight: space[8],
    paddingHorizontal: space[3],
    borderWidth: 0,
    backgroundColor: colors.backgroundGrouped
  },
  selectedFilter: { backgroundColor: colors.brandSubtle },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: hitTarget,
    paddingHorizontal: space[3],
    paddingVertical: space[2]
  },
  eyebrow: { ...textVariants.caption, color: colors.mutedForeground, fontWeight: '600' },
  tileRow: { flexDirection: 'row', gap: space[2], marginBottom: space[2] },
  microCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    minHeight: hitTarget
  },
  groupFirst: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  groupLast: { borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  separator: {
    position: 'absolute',
    bottom: 0,
    left: space[8],
    right: 0,
    borderTopWidth: borderWidth.hairline,
    borderTopColor: colors.separator
  },
  tile: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.lg,
    borderWidth: borderWidth.hairline,
    borderColor: colors.fillHover
  },
  cardMain: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space[3],
    paddingVertical: space[3]
  },
  tileMain: { borderRadius: radius.lg, paddingLeft: space[2], paddingVertical: space[2] },
  indicator: { width: space[3], alignItems: 'center', justifyContent: 'center' },
  cardBody: { flex: 1, minWidth: 0, gap: space[1] },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: space[1], minWidth: 0 },
  cardTitleLine: { flexDirection: 'row', alignItems: 'center', gap: space[2], minWidth: 0 },
  summaryLineInset: {
    paddingLeft: space[5],
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[1]
  },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    ...textVariants.subhead,
    fontWeight: '600',
    color: colors.foreground
  },
  tileTitle: { ...textVariants.footnote, fontWeight: '600' },
  shortId: { ...textVariants.mono, color: colors.mutedForeground },
  microSummary: { ...textVariants.caption, color: colors.mutedForeground, flexShrink: 1 },
  miniTag: {
    maxWidth: '100%',
    ...textVariants.caption,
    fontWeight: '500',
    paddingHorizontal: space[1],
    borderRadius: radius.sm
  },
  documentTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[1],
    borderRadius: radius.sm,
    paddingHorizontal: space[1]
  },
  documentIcon: {
    backgroundColor: colors.warningSubtle,
    borderRadius: radius.sm,
    padding: space[1]
  },
  documentTile: { backgroundColor: colors.warningSubtle },
  documentLabel: {
    ...textVariants.caption,
    color: scheme === 'dark' ? colors.warningText : colors.foreground,
    fontWeight: '600'
  },
  documentEntry: { ...textVariants.footnote, color: colors.foreground, fontWeight: '600', flex: 1 },
  documentReason: { ...textVariants.footnote, color: colors.foreground, fontWeight: '600' },
  documentInbox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[2],
    minHeight: hitTarget
  },
  dangerTag: { color: colors.dangerText, backgroundColor: colors.dangerSubtle },
  warningTag: { color: colors.warningText, backgroundColor: colors.warningSubtle },
  infoTarget: {
    width: hitTarget,
    minHeight: hitTarget,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center'
  },
  repository: { width: '100%', textAlign: 'left' },
  detailContent: { gap: space[2], paddingBottom: space[5] },
  dot: { width: 7, height: 7, borderRadius: radius.full },
  releaseOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    alignItems: 'center',
    padding: space[3],
    backgroundColor: colors.overlay
  },
  releasePanel: {
    width: '100%',
    maxHeight: '90%',
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space[4],
    gap: space[3]
  },
  sheetContent: { gap: space[3], paddingBottom: space[3] },
  prTarget: { ...StyleSheet.absoluteFill, borderRadius: radius.lg },
  deliverySurface: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: space[4],
    gap: space[3]
  },
  deliveryRow: { gap: space[1] },
  deliveryLabel: { ...textVariants.footnote, color: colors.mutedForeground },
  deliveryText: { ...textVariants.subhead, color: colors.foreground },
  deliveryLink: { ...textVariants.subhead, color: colors.brandText },
  compactOptions: { gap: 0, paddingVertical: 4 },
  bannerTitle: { ...textVariants.headline, color: colors.foreground },
  summaryLine: { ...textVariants.footnote, color: colors.mutedForeground },
  cardTitle: { ...textVariants.headline, color: colors.foreground },
  formChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  trackHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2]
  },
  stageStrip: { gap: space[2], alignItems: 'center' },
  stageTouch: { minHeight: hitTarget, minWidth: hitTarget, justifyContent: 'center' },
  stageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    minHeight: 32,
    paddingHorizontal: space[3],
    borderRadius: radius.full,
    borderWidth: borderWidth.input,
    borderColor: colors.separator,
    backgroundColor: colors.card
  },
  selectedStage: { borderColor: colors.brand, backgroundColor: colors.brand },
  cardPill: { backgroundColor: colors.fill },
  currentStage: { borderColor: colors.brandBorder, backgroundColor: colors.brandSubtle },
  doneStage: { borderColor: colors.successSubtle, backgroundColor: colors.successSubtle },
  skippedStage: { textDecorationLine: 'line-through' },
  todoInput: { flexDirection: 'row', alignItems: 'flex-end', gap: space[2] },
  todoRow: { flexDirection: 'row', alignItems: 'center', minHeight: hitTarget, gap: space[2] },
  finishCheck: { marginVertical: space[1] },
  finishReady: { ...textVariants.footnote, color: colors.successText },
  deliveryActions: {
    flexDirection: 'row',
    borderTopWidth: borderWidth.hairline,
    borderColor: colors.separator,
    gap: space[2],
    paddingVertical: space[3]
  },
  choiceRow: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44 },
  choiceValue: { maxWidth: '60%', flexShrink: 1 },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2]
  },
  week: {
    borderTopWidth: borderWidth.hairline,
    borderColor: colors.separator,
    paddingVertical: space[1]
  },
  weekDays: { flexDirection: 'row' },
  day: { flex: 1, textAlign: 'center', ...textVariants.footnote, paddingVertical: space[1] },
  event: {
    position: 'absolute',
    borderRadius: radius.sm,
    paddingHorizontal: space[1],
    height: 21,
    justifyContent: 'center'
  }
}))

const solidSurfaces =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(
        '(prefers-contrast: more), (prefers-reduced-transparency: reduce), (forced-colors: active)'
      )
    : null

function subscribeSurfaces(listener: () => void) {
  solidSurfaces?.addEventListener('change', listener)
  return () => solidSurfaces?.removeEventListener('change', listener)
}

const readSurfaces = () => solidSurfaces?.matches ?? true

const solidListStyles = uiStyleSheet((theme) => {
  const { colors } = theme
  const base = workBoardStylesSheet.resolve(theme)
  return {
    ...base,
    rowPressed: { backgroundColor: colors.separator },
    selectedFilter: {
      backgroundColor: colors.separator,
      borderColor: colors.foreground,
      borderWidth: borderWidth.input
    },
    cardPill: { backgroundColor: colors.card },
    separator: {
      ...base.separator,
      borderTopColor: colors.mutedForeground,
      borderTopWidth: borderWidth.input
    },
    tile: { ...base.tile, borderColor: colors.mutedForeground, borderWidth: borderWidth.input }
  }
})

export function useWorkListStyles() {
  const solid = useSyncExternalStore(subscribeSurfaces, readSurfaces, readSurfaces)
  return useUiStyles(solid ? solidListStyles : workBoardStylesSheet)
}

export const statusTones: Record<MobileWorkBoardStatus, StatusLabelTone> = {
  todo: 'neutral',
  pending: 'neutral',
  in_progress: 'brand',
  in_review: 'warning',
  done: 'success',
  canceled: 'neutral'
}
