import { StyleSheet } from 'react-native'
import { feedback, radii, spacing, typography } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'

export const workBoardStylesSheet = themedStyleSheet((colors) => ({
  filterTools: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: spacing.lg,
    gap: spacing.sm
  },
  tag: {
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4
  },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
  cockpitCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    paddingVertical: 0,
    paddingHorizontal: spacing.sm,
    gap: 0
  },
  cardMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm
  },
  indicator: { width: 16, alignItems: 'center' },
  cardActions: { alignItems: 'center', justifyContent: 'center', minWidth: 44 },
  detailAction: { minHeight: 36, minWidth: 44, justifyContent: 'center', alignItems: 'center' },
  formChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  pickerChips: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
    paddingHorizontal: spacing.sm
  },
  stageStrip: { gap: spacing.xs, paddingBottom: spacing.xs },
  stageTouch: { minHeight: 44, justifyContent: 'center' },
  stageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgRaised,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: radii.pill
  },
  selectedStage: { borderColor: colors.textSecondary, backgroundColor: colors.translucentFill },
  stageText: { fontSize: typography.metaSize, fontWeight: '500' },
  skippedStage: { textDecorationLine: 'line-through' },
  deliveryActions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.md
  },
  deliverySurface: {
    backgroundColor: colors.sheetGroup,
    borderRadius: radii.surface,
    padding: spacing.md,
    gap: spacing.sm
  },
  deliveryRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'baseline' },
  deliveryLabel: { width: 80, fontSize: typography.metaSize, color: colors.textSecondary },
  deliveryValue: { flex: 1, minWidth: 0 },
  deliveryText: { fontSize: 13, color: colors.textPrimary },
  deliveryLink: { fontSize: 13, textDecorationLine: 'underline', color: colors.skillToken },
  formError: { color: colors.statusRed, padding: spacing.sm },
  screen: { flex: 1, backgroundColor: colors.bgBase },
  body: { flex: 1, minHeight: 0 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.control,
    borderWidth: StyleSheet.hairlineWidth
  },
  bannerOffline: { backgroundColor: colors.bgPanel, borderColor: colors.floatingCardBorder },
  bannerError: { backgroundColor: colors.diffDeletedBg, borderColor: colors.statusRed },
  bannerCopy: { flex: 1, minWidth: 0, gap: 2 },
  bannerTitle: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  bannerDetail: { fontSize: typography.metaSize, color: colors.textSecondary },
  retryButton: {
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    backgroundColor: colors.bgRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.floatingCardBorder,
    justifyContent: 'center'
  },
  retryText: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  disabled: { opacity: feedback.disabledOpacity },
  controls: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.sm
  },
  searchWrap: {
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  searchField: { flex: 1, minWidth: 0 },
  decisionPill: { borderColor: colors.statusAmber },
  decisionText: { color: colors.statusAmberText },
  statusGrid: { paddingHorizontal: spacing.lg, gap: 6 },
  statusRow: { flexDirection: 'row', gap: 6 },
  statusTile: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    paddingHorizontal: 10,
    borderRadius: radii.control,
    backgroundColor: colors.bgPanel,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4
  },
  statusTileActive: { backgroundColor: colors.bgRaised },
  statusTileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
    minWidth: 0
  },
  dot: { width: 7, height: 7, borderRadius: radii.pill, flexShrink: 0 },
  statusLabel: { fontSize: 12, fontWeight: '500', color: colors.textSecondary, flexShrink: 1 },
  statusLabelActive: { color: colors.textPrimary, fontWeight: '600' },
  statusCount: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums']
  },
  statusCountActive: { color: colors.textPrimary },
  statusCountZero: { color: colors.textMuted, fontWeight: '500' },
  groupStrip: { paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: 'center' },
  pillTouch: { minHeight: 40, justifyContent: 'center' },
  pill: {
    height: 30,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.bgPanel,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    justifyContent: 'center'
  },
  pillActive: { backgroundColor: colors.bgRaised, borderColor: colors.textSecondary },
  pillText: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
  pillTextActive: { color: colors.textPrimary, fontWeight: '600' },
  list: { paddingTop: spacing.xs },
  listToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs
  },
  toolbarTitle: { fontSize: 13, fontWeight: '600', color: colors.textPrimary },
  toolbarAction: { minHeight: 32, justifyContent: 'center' },
  toolbarActionText: { fontSize: typography.metaSize, fontWeight: '500', color: colors.accentBlue },
  groupHeader: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm
  },
  groupTitle: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  countPill: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums']
  },
  card: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.md,
    borderRadius: radii.surface,
    backgroundColor: colors.bgPanel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    gap: spacing.sm
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardMeta: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  identifier: {
    fontSize: typography.metaSize,
    fontFamily: typography.monoFamily,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums']
  },
  priorityBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth
  },
  priorityText: { fontSize: 11, fontWeight: '600', lineHeight: 14 },
  signal: {
    maxWidth: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    color: colors.textSecondary,
    fontSize: typography.metaSize,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2
  },
  waitingSignal: { backgroundColor: colors.agentQuestionTint, color: colors.statusAmberText },
  pilotSignal: { backgroundColor: colors.skillTokenSurface, color: colors.skillToken },
  summaryLine: { fontSize: typography.metaSize, color: colors.textSecondary },
  cardTitle: { fontSize: 15, fontWeight: '600', lineHeight: 21, color: colors.textPrimary },
  repoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  repoChip: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: colors.bgRaised
  },
  repoText: { fontSize: 12, color: colors.textSecondary, flexShrink: 1 },
  jumpRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
  jumpChip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.floatingCardBorder
  },
  jumpText: { fontSize: 13, fontWeight: '500', color: colors.textPrimary }
}))
