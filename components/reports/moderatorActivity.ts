import type {
  ToolsOzoneReportGetHistoricalStats,
  ToolsOzoneReportQueryModeratorActivity,
} from '@atproto/api'
import { addDays, addMilliseconds, differenceInCalendarDays } from 'date-fns'
import {
  getStatsWindow,
  STATS_PERIODS,
  type StatsPeriod,
} from './stats/statsWindow'

export type ActivityRow = ToolsOzoneReportQueryModeratorActivity.ActivityRow
export type ActivityParams = ToolsOzoneReportQueryModeratorActivity.QueryParams
export type ActivityPage = ToolsOzoneReportQueryModeratorActivity.OutputSchema
export type ModeratorRange = { startDate: string; endDate: string }
export type ModeratorDurationUnit = 'minutes' | 'hours' | 'days'
export type ModeratorFilters = {
  moderatorDid: string
  memberQueueId?: number
  period: StatsPeriod | 'TimeBlock' | 'Custom'
  range?: ModeratorRange
  types: string[]
}

const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000
export const TIME_BLOCK_HOURS = 8

export function utcToday(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10)
}

export function readModeratorFilters(
  params: URLSearchParams,
): ModeratorFilters {
  const queueId = Number(params.get('memberQueue'))
  const selectedPeriod = params.get('period')
  const period =
    selectedPeriod === 'Custom'
      ? selectedPeriod
      : (STATS_PERIODS.find((value) => value === selectedPeriod) ?? 'TimeBlock')
  return {
    moderatorDid: params.get('moderatorDid') ?? '',
    memberQueueId:
      Number.isSafeInteger(queueId) && queueId > 0 ? queueId : undefined,
    period,
    ...(period === 'Custom' && {
      range: {
        startDate: params.get('rangeStart') ?? '',
        endDate: params.get('rangeEnd') ?? '',
      },
    }),
    types: [...new Set(params.getAll('activityType'))].sort(),
  }
}

export function writeModeratorFilters(
  params: URLSearchParams,
  filters: ModeratorFilters,
) {
  const next = new URLSearchParams(params)
  if (filters.moderatorDid) next.set('moderatorDid', filters.moderatorDid)
  else next.delete('moderatorDid')
  if (filters.memberQueueId)
    next.set('memberQueue', String(filters.memberQueueId))
  else next.delete('memberQueue')
  if (filters.period === 'TimeBlock') next.delete('period')
  else next.set('period', filters.period)
  if (filters.period === 'Custom' && filters.range) {
    next.set('rangeStart', filters.range.startDate)
    next.set('rangeEnd', filters.range.endDate)
  } else {
    next.delete('rangeStart')
    next.delete('rangeEnd')
  }
  for (const key of [
    'view',
    'activityRange',
    'activityStart',
    'activityEnd',
    'activityQueue',
    'includeAutomated',
  ])
    next.delete(key)
  next.delete('activityType')
  for (const type of [...new Set(filters.types)].sort())
    next.append('activityType', type)
  return next
}

export function activityFilterError(
  filters: ModeratorFilters,
): string | undefined {
  if (filters.types.length > 40) return 'Choose at most 40 activity types.'
}

export function parseUtcDateTime(value: string) {
  const input = value.replace(/Z$/, '')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(input))
    return undefined
  const time = new Date(`${input}Z`)
  if (!Number.isFinite(time.getTime())) return undefined
  const normalized = time.toISOString()
  return normalized.startsWith(input) ? normalized : undefined
}

export function formatModeratorDateTime(instant: string) {
  const date = new Date(instant)
  const localClock = date.getTime() - date.getTimezoneOffset() * 60_000
  return new Date(localClock).toISOString().slice(0, -1)
}

export function parseModeratorDateTime(value: string) {
  const utcClock = parseUtcDateTime(value)
  if (!utcClock) return undefined
  const localClock = utcClock.slice(0, -1)
  const instant = new Date(localClock).toISOString()
  // A skipped local time normalizes to a different clock time during a DST gap.
  return formatModeratorDateTime(instant) === localClock ? instant : undefined
}

export function parseModeratorRange(start: string, end: string) {
  const startDate = parseUtcDateTime(start)
  const endDate = parseUtcDateTime(end)
  if (!startDate || !endDate || startDate >= endDate) return undefined
  return { startDate, endDate }
}

export function moderatorPresetRange(period: StatsPeriod, day: string) {
  const window = getStatsWindow(period, day)
  return {
    startDate: window.startDate,
    endDate: new Date(Date.parse(window.endDate) + DAY_MS).toISOString(),
  }
}

export function currentModeratorTimeBlock(now = Date.now()): ModeratorRange {
  const start = new Date(now)
  const startHour =
    Math.floor(start.getHours() / TIME_BLOCK_HOURS) * TIME_BLOCK_HOURS
  const end = new Date(now)
  start.setHours(startHour, 0, 0, 0)
  end.setHours(startHour + TIME_BLOCK_HOURS, 0, 0, 0)
  return { startDate: start.toISOString(), endDate: end.toISOString() }
}

export function moderatorRangeDuration(
  { startDate, endDate }: ModeratorRange,
  preferredUnit?: ModeratorDurationUnit,
): { value: number; unit: ModeratorDurationUnit } {
  const start = new Date(startDate)
  const end = new Date(endDate)
  if (!preferredUnit || preferredUnit === 'days') {
    const days = differenceInCalendarDays(end, start)
    if (days > 0 && addDays(start, days).getTime() === end.getTime()) {
      return { value: days, unit: 'days' }
    }
  }
  const elapsed = end.getTime() - start.getTime()
  if (preferredUnit === 'minutes' || (!preferredUnit && elapsed < HOUR_MS)) {
    return { value: elapsed / MINUTE_MS, unit: 'minutes' }
  }
  return { value: elapsed / HOUR_MS, unit: 'hours' }
}

export function moderatorRangeFromDuration(
  startDate: string,
  value: number,
  unit: ModeratorDurationUnit,
) {
  if (
    !Number.isFinite(value) ||
    value <= 0 ||
    (unit === 'days' && !Number.isSafeInteger(value))
  )
    return undefined
  const start = new Date(startDate)
  const end =
    unit === 'days'
      ? addDays(start, value)
      : addMilliseconds(
          start,
          Math.round(value * (unit === 'hours' ? HOUR_MS : MINUTE_MS)),
        )
  if (!Number.isFinite(end.getTime())) return undefined
  return parseModeratorRange(startDate, end.toISOString())
}

export function moderatorRange(filters: ModeratorFilters, reviewTime: number) {
  if (filters.period === 'Custom') {
    return parseModeratorRange(
      filters.range?.startDate ?? '',
      filters.range?.endDate ?? '',
    )
  }
  if (filters.period === 'TimeBlock')
    return currentModeratorTimeBlock(reviewTime)
  return moderatorPresetRange(filters.period, utcToday(reviewTime))
}

export function supportsModeratorLiveRefresh(
  period: ModeratorFilters['period'],
) {
  return period === 'TimeBlock' || period === 'Today'
}

export function moderatorSummaryDays({ startDate, endDate }: ModeratorRange) {
  const firstDay = startDate.slice(0, 10)
  const lastDay = utcToday(Date.parse(endDate) - 1)
  return {
    firstDay,
    lastDay,
    days: (Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS + 1,
  }
}

export function activityParams(
  filters: ModeratorFilters,
  range: ModeratorRange,
  limit: number,
): ActivityParams {
  return {
    moderator: filters.moderatorDid,
    createdAfter: range.startDate,
    createdBefore: range.endDate,
    types: filters.types.length ? filters.types : undefined,
    limit,
  }
}

export function moderatorStatsParams(
  moderatorDid: string,
  range: ModeratorRange,
) {
  const { firstDay, lastDay } = moderatorSummaryDays(range)
  return {
    moderatorDid,
    startDate: `${firstDay}T00:00:00.000Z`,
    endDate: `${lastDay}T00:00:00.000Z`,
    limit: 100,
  }
}

export async function fetchModeratorStats(
  params: ToolsOzoneReportGetHistoricalStats.QueryParams,
  getPage: (
    params: ToolsOzoneReportGetHistoricalStats.QueryParams,
  ) => Promise<ToolsOzoneReportGetHistoricalStats.OutputSchema>,
  signal?: AbortSignal,
) {
  const stats: ToolsOzoneReportGetHistoricalStats.OutputSchema['stats'] = []
  let cursor: string | undefined
  do {
    signal?.throwIfAborted()
    const page = await getPage({ ...params, cursor })
    stats.push(...page.stats)
    cursor = page.cursor
  } while (cursor)
  return stats
}

export function activityIdentity(row: ActivityRow) {
  return `${row.source}:${row.id}`
}

export function reportReviewHref(id: number) {
  return `/reports/${id}?activityReview=true`
}

export function activityAccessDenied(error: unknown) {
  const e = error as { status?: number; error?: string } | undefined
  return (
    e?.status === 401 ||
    e?.status === 403 ||
    e?.error === 'Forbidden' ||
    e?.error === 'AuthRequired'
  )
}
