/**
 * Public entry point of the NebulaHome design system.
 *
 * Only what more than one screen uses lives here. A component a single page needs belongs to
 * that page until a second one wants it - a design system assembled in advance is a set of
 * guesses about screens nobody has drawn yet.
 *
 * What is here arrived by that rule rather than in advance of it: every one of these was already
 * being used by several screens from inside the application, where the settings section and the
 * authentication screens had each grown their own copy of the same idea. Moving them out is what
 * makes a change to a badge a change to every badge.
 *
 * `PasswordField` is deliberately *not* exported: it knows the password rules, which are a
 * product decision rather than a shape, so it stays in the application.
 *
 * Icons are exported, but as ids rather than glyphs. Every icon the interface shows is a
 * catalogue icon drawn by `CatalogueIcon`; the ones the chrome itself uses are the ids in
 * `UI_ICON_IDS`, each bundled with its drawing so the sign-in page has a lock before anybody has
 * signed in, and replaced by the catalogue's answer once somebody has. Nothing here draws a
 * glyph of its own.
 */
export { AddTile, type AddTileProps } from './components/add-tile.js';
export { AppIcon, type AppIconProps } from './components/app-icon.js';
export { Badge, type BadgeProps, type BadgeTone } from './components/badge.js';
export {
  Block,
  BlockAdd,
  BlockBranch,
  BlockDragGhost,
  BlockDropLine,
  BlockDropZone,
  BlockGrip,
  BlockGroup,
  BlockJoin,
  BlockGlyph,
  BlockLaneConnector,
  BlockLaneHead,
  BlockLaneSection,
  BlockNode,
  BlockNotice,
  BlockStatus,
  isBlockSelectClick,
  laneClass,
  type BlockAddProps,
  type BlockBranchProps,
  type BlockJoinProps,
  type BlockDragGhostProps,
  type BlockDropZoneProps,
  type BlockGripProps,
  type BlockGroupProps,
  type BlockLane,
  type BlockGlyphProps,
  type BlockLaneHeaderProps,
  type BlockLaneHeadProps,
  type BlockNodeProps,
  type BlockNoticeProps,
  type BlockProps,
  type BlockRename,
  type BlockStatusProps,
  type BlockStatusTone,
} from './components/block.js';
export { BlockCell, type BlockCellProps } from './components/block-cell.js';
export type { BlockNodePoint } from './components/block-shell.js';
export {
  BlockPlate,
  PLATE_HEIGHTS,
  PlateHead,
  PlateLines,
  type BlockIssue,
  type BlockPlateProps,
  type PlateLine,
} from './components/block-plate.js';
export {
  ColorWheel,
  colorAt,
  wheelColor,
  type ColorWheelProps,
  type WheelColor,
} from './components/color-wheel.js';
export { BrowseTile, TILE_GRID, type BrowseTileProps } from './components/browse-tile.js';
export { Button, buttonFace, type ButtonProps, type ButtonTone } from './components/button.js';
export {
  Calendar,
  dayKey,
  formatDay,
  formatDayRange,
  shiftDay,
  todayKey,
  type CalendarDayLook,
  type CalendarProps,
  type DayPick,
  type DayRange,
} from './components/calendar.js';
export { DateField, type DateFieldProps } from './components/date-field.js';
export { TimeField, parseClock, type TimeFieldProps } from './components/time-field.js';
export { Tooltip, type TooltipProps } from './components/tooltip.js';
export { useClickOutside, useEscape, useNow, type OutsideTarget } from './lib/hooks.js';
export { useHold, type Hold, type HoldHandlers } from './lib/use-hold.js';
export { Chip, type ChipProps } from './components/chip.js';
export { ChipGroup, type ChipGroupOption, type ChipGroupProps } from './components/chip-group.js';
export { DataTable, type DataTableProps, type HiddenHeading } from './components/data-table.js';
export { Callout, type CalloutProps } from './components/callout.js';
export { Card, CardHead, type CardHeadProps, type CardProps } from './components/card.js';
export { CardHeading, type CardHeadingProps } from './components/card-heading.js';
export { CatalogueIcon, type CatalogueIconProps } from './components/catalogue-icon.js';
export {
  CheckGroup,
  CheckRow,
  type CheckGroupProps,
  type CheckRowProps,
} from './components/check-group.js';
export { Checkbox, type CheckboxProps } from './components/checkbox.js';
export {
  CheckGlyph,
  CheckMark,
  type CheckGlyphProps,
  type CheckMarkProps,
} from './components/check-mark.js';
export { Collapse, type CollapseProps } from './components/collapse.js';
export { Disclosure, type DisclosureProps } from './components/disclosure.js';
export { CheckList, type CheckListItem, type CheckListProps } from './components/check-list.js';
export { ColorSwatches, type ColorSwatchesProps } from './components/color-swatches.js';
export { EmptyState, type EmptyStateProps } from './components/empty-state.js';
export {
  EventBars,
  type EventBar,
  type EventBarsProps,
  type EventBarTone,
} from './components/event-bars.js';
export {
  FIELD_LABEL_CLASSES,
  FieldShell,
  type FieldIds,
  type FieldShellProps,
} from './components/field-shell.js';
export { Figure, type FigureProps } from './components/figure.js';
export {
  GROUP_TILE_COVER,
  GROUP_TILE_GRID,
  GROUP_TILE_GRID_DENSE,
  GroupTile,
  type GroupTileMember,
  type GroupTileProps,
} from './components/group-tile.js';
export {
  DetailHero,
  HeroFact,
  HeroMark,
  HERO_BACK,
  type DetailHeroProps,
  type HeroFactProps,
  type HeroMarkProps,
} from './components/detail-hero.js';
export { FactGrid, type Fact, type FactGridProps } from './components/fact-grid.js';
export {
  FilterChips,
  type ActiveFilter,
  type FilterChipsProps,
} from './components/filter-chips.js';
export {
  HealthCard,
  HealthStrip,
  type HealthAction,
  type HealthCardProps,
  type HealthStripProps,
  type HealthTone,
} from './components/health-strip.js';
export { HoldButton, type HoldButtonProps } from './components/hold-button.js';
export { LinkedTag, type LinkedTagProps } from './components/linked-tag.js';
export {
  ListRow,
  RowList,
  ROW_LIST_MORE,
  type ListRowProps,
  type RowListProps,
} from './components/list-row.js';
export {
  ContextMenu,
  Menu,
  MENU_SURFACE,
  type ContextMenuProps,
  type MenuItem,
  type MenuProps,
  type MenuState,
} from './components/menu.js';
export { MenuButton, type MenuButtonProps } from './components/menu-button.js';
export { Note, type NoteProps, type NoteTone } from './components/note.js';
export { OverflowMenu, type OverflowMenuProps } from './components/overflow-menu.js';
export {
  Pagination,
  pageSlots,
  TableFooter,
  type PageSlot,
  type PaginationProps,
  type TableFooterProps,
} from './components/pagination.js';
export { RadioGroup, type RadioGroupProps, type RadioOption } from './components/radio-group.js';
export { RadioMark, type RadioMarkProps } from './components/radio-mark.js';
export { Section, type SectionProps } from './components/section.js';
export { SegmentBar, type BarSegment, type SegmentBarProps } from './components/segment-bar.js';
export {
  TabPanel,
  Tabs,
  type TabItem,
  type TabPanelProps,
  type TabsProps,
} from './components/tabs.js';
export { WizardSteps, type WizardStepsProps } from './components/wizard-steps.js';
export { EmptyNote, type EmptyNoteProps } from './components/empty-note.js';
export { FormMessage, type FormMessageProps } from './components/form-message.js';
export { GroupLabel, type GroupLabelProps, type GroupLabelTone } from './components/group-label.js';
export { Hint, type HintProps } from './components/hint.js';
export { Kbd, type KbdProps } from './components/kbd.js';
export { IconWell, type IconWellProps } from './components/icon-well.js';
export { ModalMark, type ModalMarkProps, type ModalMarkTone } from './components/modal-mark.js';
export type { HintSide } from './lib/hint-side.js';
export { IconButton, iconButtonFace, type IconButtonProps } from './components/icon-button.js';
export { Loading, LOADING_DELAY_MS, type LoadingProps } from './components/loading.js';
export { Logo, type LogoProps } from './components/logo.js';
export { ConfirmDialog, type ConfirmDialogProps } from './components/confirm-dialog.js';
export {
  Modal,
  ModalActions,
  type ModalActionsProps,
  type ModalProps,
} from './components/modal.js';
export { isMotionReduced, playMotion } from './lib/motion.js';
export { useIsPhone } from './lib/phone.js';
export { markMatch } from './lib/mark-match.js';
export { pickedSummary, type PickedSummary } from './lib/picked-summary.js';
export { foldForSearch, matchesQuery, queryWords } from './lib/search-text.js';
export { PAGE_CRUMB, PageHeader, type PageHeaderProps } from './components/page-header.js';
export { FileDrop, type FileDropProps } from './components/file-drop.js';
export { WeekdayPicker, type WeekdayPickerProps } from './components/weekday-picker.js';
export { ChoiceChips, type ChipChoice, type ChoiceChipsProps } from './components/choice-chips.js';
export { NoMatches, type NoMatchesProps } from './components/no-matches.js';
export {
  Facet,
  ShowOnly,
  StatusFacet,
  type FacetProps,
  type ShowOnlyProps,
  type StatusChoice,
  type StatusFacetProps,
} from './components/facet.js';
export { PickFacet, type PickFacetProps, type PickOption } from './components/pick-facet.js';
export { SortHeader, type SortHeaderProps, type SortState } from './components/sort-header.js';
export { DetailPlaceholder, type DetailPlaceholderProps } from './components/detail-placeholder.js';
export { Refusal, type RefusalProps } from './components/refusal.js';
export { SearchField, type SearchFieldProps } from './components/search-field.js';
export {
  CopyButton,
  Snippet,
  type CopyButtonProps,
  type SnippetProps,
} from './components/copy-button.js';
export {
  ChoiceCard,
  ChoiceCards,
  type ChoiceCardProps,
  type ChoiceCardsProps,
} from './components/choice-card.js';
export { SignalBars, type SignalBarsProps } from './components/signal-bars.js';
export { DeviceTag, type DeviceTagProps } from './components/device-tag.js';
export {
  CapabilityChip,
  CountTag,
  type CapabilityChipProps,
  type CountTagProps,
  type CountTagTone,
} from './components/count-tag.js';
export { copyText, lastCopiedText } from './lib/clipboard.js';
export { SaveBar, type SaveBarProps } from './components/save-bar.js';
export {
  SPARK_HEIGHT,
  Sparkline,
  sparkLine,
  sparkPoints,
  StatTile,
  tipPlace,
  type SparklineProps,
  type SparkPoint,
  type StatTileProps,
} from './components/sparkline.js';
export { ToggleChip, type ToggleChipProps } from './components/toggle-chip.js';
export { Panel, type PanelProps } from './components/panel.js';
export { PanelNote, type PanelNoteProps } from './components/panel-note.js';
export { PanelRow, type PanelRowProps } from './components/panel-row.js';
export {
  PickerFooterAction,
  PickerFooterClear,
  PickerPanel,
  type PickerFooterActionProps,
  type PickerFooterClearProps,
  type PickerOption,
  type PickerPanelProps,
  type PickerSection,
  type PickerSelection,
} from './components/picker-panel.js';
export { PickerTrigger, type PickerTriggerProps } from './components/picker-trigger.js';
export { Pill, type PillProps, type PillSize, type PillTone } from './components/pill.js';
export { Popover, type PopoverProps } from './components/popover.js';
export { ProgressBar, type ProgressBarProps } from './components/progress-bar.js';
export { QrCode, type QrCodeProps } from './components/qr-code.js';
export {
  Segmented,
  type SegmentedOption,
  type SegmentedOptionTone,
  type SegmentedProps,
} from './components/segmented.js';
export { SetupSteps, type SetupStep, type SetupStepsProps } from './components/setup-steps.js';
export { Slider, sliderPercent, type SliderProps } from './components/slider.js';
export { Spinner, type SpinnerProps } from './components/spinner.js';
export { StatusDot, type StatusDotProps, type StatusDotTone } from './components/status-dot.js';
export { readTypedNumber, Stepper, stepValue, type StepperProps } from './components/stepper.js';
export { Switch, type SwitchProps } from './components/switch.js';
export {
  SelectField,
  type SelectFieldProps,
  type SelectOption,
} from './components/select-field.js';
export { TagChip, type TagChipProps } from './components/tag-chip.js';
export {
  TileAction,
  TileChip,
  TileFact,
  type TileActionProps,
  type TileChipProps,
  type TileFactProps,
} from './components/tile-parts.js';
export { TextArea, type TextAreaProps } from './components/text-area.js';
export { TextField, type TextFieldProps } from './components/text-field.js';
export {
  clearToasts,
  dismissToast,
  toast,
  Toaster,
  TOAST_DURATIONS,
  useToastsShown,
  useToastsTop,
  type ToastAction,
  type ToastKind,
  type ToastMessage,
} from './components/toast.js';
export { brandOf } from './lib/brand.js';
export { PHONE_QUERY } from './lib/phone-query.js';
export { TONE_DOT, type DotTone } from './lib/tone-dot.js';
export {
  NEUTRAL_HUE_CLASS,
  TAG_FILL_CLASSES,
  TAG_HUE_CLASSES,
  TAG_TINT_CLASSES,
} from './lib/tag-colors.js';
export {
  IconOverridesProvider,
  useIconOverride,
  type IconDrawing,
  type IconOverrides,
  type IconOverridesProviderProps,
} from './icons/icon-overrides.js';
export { BUILTIN_UI_FRAME, BUILTIN_UI_NODES, UI_ICON_IDS, type UiIconId } from './icons/ui-set.js';
export {
  hostFor,
  placeUnder,
  useAnchoredPlacement,
  type AnchoredList,
  type Placement,
} from './lib/anchored-list.js';
export { cn } from './lib/cn.js';
export { controlFace, type ControlFaceVariants } from './lib/control-face.js';
export { DayStrip, type DayStripProps } from './components/day-strip.js';
export { NowCard, type NowCardProps, type NowCardTone } from './components/now-card.js';
export {
  ReadingBar,
  type ReadingBarProps,
  type ReadingBarZoneTone,
} from './components/reading-bar.js';
export {
  CanvasPanel,
  CanvasPanelHead,
  CanvasPanelSection,
  type CanvasPanelHeadProps,
  type CanvasPanelProps,
  type CanvasPanelSheet,
  SHEET_HEIGHT,
  type CanvasPanelSectionProps,
} from './components/canvas-panel.js';
export { Island, IslandDivider, type IslandProps } from './components/island.js';
export {
  ActionTile,
  ActionTiles,
  type ActionTileProps,
  type ActionTilesProps,
} from './components/action-tile.js';
export { RunStrip, type RunStripProps, type RunStripRun } from './components/run-strip.js';
