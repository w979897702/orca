import type { MobileWorkBoardStatus } from './work-board-model'
import type { StatusLabelTone } from '../ui/components/Badge'
import { uiStyleSheet } from '../ui/theme/ui-theme'
import { radius, space, borderWidth } from '../ui/theme/tokens'
import { textVariants } from '../ui/theme/typography'

export const workBoardStylesSheet = uiStyleSheet(({ colors }) => ({
  badgeAnchor: { position: 'absolute', top: 0, left: 0 },
  formError: { ...textVariants.footnote, color: colors.dangerText },
  sheetTitle: { ...textVariants.title, color: colors.foreground },
  calendarCard: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[2] },
  actionInsets: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], padding: space[3] },
  sectionBleed: { marginHorizontal: -space[4] },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    paddingBottom: space[4]
  },
  screen: { flex: 1, backgroundColor: colors.backgroundGrouped },
  body: { flex: 1, minHeight: 0 },
  flex: { flex: 1, minWidth: 0 },
  controls: { paddingHorizontal: space[4], paddingTop: space[2], gap: space[1] },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusRow: { flexDirection: 'row', gap: space[1], alignItems: 'center' },
  groupStrip: { gap: space[2], alignItems: 'center' },
  groupHeader: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[4]
  },
  tag: { flexDirection: 'row', gap: space[1], alignItems: 'center', minHeight: 44 },
  card: {
    marginHorizontal: space[4],
    marginBottom: space[2],
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: borderWidth.hairline,
    borderColor: colors.separator,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: space[1]
  },
  cardMain: { flex: 1, minWidth: 0, padding: space[3], gap: space[1] },
  dot: { width: 7, height: 7, borderRadius: radius.full },
  sheetContent: { gap: space[3], paddingBottom: space[3] },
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
  identifier: { ...textVariants.mono, color: colors.mutedForeground },
  bannerTitle: { ...textVariants.headline, color: colors.foreground },
  summaryLine: { ...textVariants.footnote, color: colors.mutedForeground },
  cardTitle: { ...textVariants.headline, color: colors.foreground },
  formChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], alignItems: 'center' },
  stageStrip: { gap: space[2], alignItems: 'center' },
  stageTouch: { minHeight: 44, justifyContent: 'center' },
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

export const statusTones: Record<MobileWorkBoardStatus, StatusLabelTone> = {
  todo: 'neutral',
  pending: 'neutral',
  in_progress: 'brand',
  in_review: 'warning',
  done: 'success',
  canceled: 'neutral'
}
