import type { MobileWorkBoardStatus } from './work-board-model'
import type { StatusLabelTone } from '../ui/components/Badge'
import { uiStyleSheet } from '../ui/theme/ui-theme'
import { radius, space, borderWidth } from '../ui/theme/tokens'
import { textVariants } from '../ui/theme/typography'

export const workBoardStylesSheet = uiStyleSheet(({ colors }) => ({
  badgeAnchor: { position: 'absolute', top: -3, left: -6 },
  formError: { ...textVariants.footnote, color: colors.dangerText },
  sheetTitle: { ...textVariants.title, color: colors.foreground },
  calendarCard: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space[2] },
  actionInsets: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2], padding: space[3] },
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
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusRow: { flexDirection: 'row', gap: space[1], alignItems: 'center' },
  groupStrip: { gap: space[2], alignItems: 'center' },
  filterTouch: { minHeight: 30, justifyContent: 'center' },
  filterChip: { minHeight: 26, paddingHorizontal: 10 },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 5
  },
  eyebrow: { ...textVariants.caption, color: colors.mutedForeground, fontWeight: '600' },
  tileRow: { flexDirection: 'row', gap: 7, marginBottom: 7 },
  microCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: borderWidth.hairline,
    borderColor: colors.separator,
    backgroundColor: colors.card,
    borderRadius: 12,
    marginBottom: 6,
    minHeight: 55
  },
  tile: { flex: 1, minWidth: 0, minHeight: 50, marginBottom: 0, borderRadius: 11 },
  cardMain: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 12,
    paddingVertical: 7
  },
  tileMain: { paddingLeft: 9, paddingVertical: 5 },
  cardBody: { flex: 1, minWidth: 0, gap: 2 },
  metaLine: { flexDirection: 'row', alignItems: 'center', gap: 4, minWidth: 0 },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: colors.foreground
  },
  tileTitle: { fontSize: 13, lineHeight: 17 },
  shortId: { ...textVariants.mono, fontSize: 10.5, lineHeight: 15, color: colors.mutedForeground },
  microSummary: { flex: 1, minWidth: 0, ...textVariants.caption, color: colors.mutedForeground },
  tileSummary: { fontSize: 11, lineHeight: 15 },
  miniTag: {
    maxWidth: '34%',
    fontSize: 10.5,
    lineHeight: 15,
    fontWeight: '500',
    paddingHorizontal: 4,
    borderRadius: 4
  },
  groupTag: { color: colors.brandText, backgroundColor: colors.brandSubtle },
  dangerTag: { color: colors.dangerText, backgroundColor: colors.dangerSubtle },
  warningTag: { color: colors.warningText, backgroundColor: colors.warningSubtle },
  infoTarget: { width: 36, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  tileInfo: { width: 25, justifyContent: 'flex-start', paddingTop: 7 },
  detailContent: { gap: 8, paddingBottom: 8 },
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
  stageTouch: { minHeight: 36, justifyContent: 'center' },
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
  todoRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: space[2] },
  finishCheck: { maxHeight: textVariants.footnote.lineHeight * 2, marginVertical: space[1] },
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

export const statusTones: Record<MobileWorkBoardStatus, StatusLabelTone> = {
  todo: 'neutral',
  pending: 'neutral',
  in_progress: 'brand',
  in_review: 'warning',
  done: 'success',
  canceled: 'neutral'
}
