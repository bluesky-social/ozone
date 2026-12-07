import { ActionButton } from '@/common/buttons'
import { Checkbox, Select } from '@/common/forms'
import { LoadMoreButton } from '@/common/LoadMoreButton'
import { HelpTooltip } from '@/common/HelpTooltip'
import { ArrowPathIcon, FunnelIcon } from '@heroicons/react/24/outline'
import { Card } from '@/common/Card'
import { TextWithLinks } from '@/common/TextWithLinks'
import { ModEventItem } from '@/mod-event/EventItem'
import { ModToolProvider } from '@/mod-event/ModToolContext'
import {
  DEFAULT_MOD_EVENT_PAGE_SIZE,
  MOD_EVENT_TITLES,
} from '@/mod-event/constants'
import Link from 'next/link'
import { useRef, useState } from 'react'
import { ModeratorDateRangePicker } from './ModeratorDateRangePicker'
import { ModeratorDirectory } from './ModeratorDirectory'
import { ActivityItem } from './ReportActions'
import {
  activityAccessDenied,
  activityFilterError,
  activityIdentity,
  activityParams,
  moderatorRange,
  moderatorSummaryDays,
  reportReviewHref,
  supportsModeratorLiveRefresh,
  type ActivityParams,
  type ActivityRow,
  type ModeratorFilters,
  type ModeratorRange,
} from './moderatorActivity'
import { OverviewStats } from './stats/OverviewStats'
import { summarizeStats } from './stats/reportStats'
import { useModeratorActivity, useModeratorStats } from './useModeratorActivity'

const ACTIVITY_TITLES: Record<string, string> = {
  queueActivity: 'Routed',
  assignmentActivity: 'Assigned',
  unassignmentActivity: 'Unassigned',
  escalationActivity: 'Escalated',
  closeActivity: 'Closed',
  reopenActivity: 'Reopened',
  noteActivity: 'Note',
}
const EVENT_TITLES: Record<string, string> = MOD_EVENT_TITLES
const linkClass = 'text-blue-600 hover:underline dark:text-blue-400'
const summaryDateFormatter = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long',
  timeZone: 'UTC',
})

export function ModeratorAnalytics({
  filters,
  onChange,
  reviewTime,
  onReviewTimeChange,
}: {
  filters: ModeratorFilters
  onChange: (update: (current: ModeratorFilters) => ModeratorFilters) => void
  reviewTime: number
  onReviewTimeChange: (period: ModeratorFilters['period'], time: number) => void
}) {
  const container = useRef<HTMLElement>(null)
  const [liveRefresh, setLiveRefresh] = useState(false)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_MOD_EVENT_PAGE_SIZE)
  const range = moderatorRange(filters, reviewTime)
  const params = range && activityParams(filters, range, pageSize)
  const error = activityFilterError(filters)
  const selectModerator = (did: string) => {
    if (filters.period === 'TimeBlock')
      onReviewTimeChange('TimeBlock', Date.now())
    onChange((current) => ({ ...current, moderatorDid: did }))
    container.current?.closest('[data-analytics-scroll]')?.scrollTo({ top: 0 })
  }
  return (
    <section
      ref={container}
      aria-label="Moderator analytics"
      className="space-y-5"
    >
      {!filters.moderatorDid ? (
        <ModeratorDirectory
          onSelect={selectModerator}
          queueId={filters.memberQueueId}
          onQueueChange={(memberQueueId) =>
            onChange((current) => ({ ...current, memberQueueId }))
          }
        />
      ) : (
        <>
          {range && (
            <ModeratorSummary
              moderatorDid={filters.moderatorDid}
              range={range}
            />
          )}
          <div className="mx-auto w-full max-w-3xl space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold">Activity history</h2>
                <HelpTooltip
                  label="About activity history"
                  content="Includes this moderator’s report activity and moderation events across all queues within the selected time range. Activity types narrows the list. Automated activity is excluded. Timestamps are shown in UTC."
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                Entries per page
                <Select
                  className="py-1 pl-2 pr-8 text-sm"
                  value={pageSize}
                  onChange={(event) => setPageSize(Number(event.target.value))}
                >
                  {[25, 50, 75, 100].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <ActivityFilters
              key={filters.moderatorDid}
              filters={filters}
              onChange={onChange}
              range={range}
              onRangeChange={(nextRange) => {
                onChange((current) => {
                  if (
                    current.moderatorDid !== filters.moderatorDid ||
                    current.period !== filters.period ||
                    current.range?.startDate !== filters.range?.startDate ||
                    current.range?.endDate !== filters.range?.endDate
                  )
                    return current
                  return { ...current, period: 'Custom', range: nextRange }
                })
              }}
              onReset={() => {
                onReviewTimeChange('TimeBlock', Date.now())
                onChange((current) => ({
                  ...current,
                  period: 'TimeBlock',
                  range: undefined,
                  types: [],
                }))
              }}
              liveRefresh={liveRefresh}
              onLiveRefreshChange={setLiveRefresh}
            />
            {error ? (
              <p role="alert">{error}</p>
            ) : params ? (
              <ModeratorActivityHistory
                key={JSON.stringify(params)}
                params={params}
                period={filters.period}
                liveRefresh={liveRefresh}
                onCurrentPeriod={() =>
                  onReviewTimeChange(filters.period, Date.now())
                }
              />
            ) : null}
          </div>
        </>
      )}
    </section>
  )
}

function ModeratorSummary({
  moderatorDid,
  range,
}: {
  moderatorDid: string
  range: ModeratorRange
}) {
  const query = useModeratorStats(moderatorDid, range)
  const rows = query.data ?? []
  const summary = summarizeStats(rows)
  const { days, firstDay, lastDay } = moderatorSummaryDays(range)
  const firstDate = summaryDateFormatter.format(new Date(firstDay))
  const includedDates =
    firstDay === lastDay
      ? firstDate
      : `${firstDate} to ${summaryDateFormatter.format(new Date(lastDay))}`
  const latest = rows
    .flatMap((row) => (row.computedAt ? [row.computedAt] : []))
    .sort()
    .at(-1)
  const coverage = [
    ['Reports closed', summary.coverage.closedCount],
    ['Action rate', summary.coverage.actionRate],
    ['Escalations', summary.coverage.escalatedCount],
    ['Average handling time', summary.coverage.avgHandlingTimeSec],
    ['Closure target', summary.coverage.closureTargetMetRate],
  ] as const
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="font-semibold">Summary</h2>
        <HelpTooltip
          label="Summary date coverage"
          content={`Includes ${includedDates} (UTC). Summary stats cover full days.`}
        />
      </div>
      <OverviewStats
        {...summary}
        rows={rows}
        showPending={false}
        lastUpdated={latest}
        isLoading={query.isLoading}
        isError={query.isError}
        refetch={query.refetch}
      />
      {!query.isLoading &&
        !query.isError &&
        coverage.some(([, covered]) => (covered ?? 0) < days) && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Partial coverage:{' '}
            {coverage
              .map(
                ([label, covered]) => `${label}: ${covered ?? 0}/${days} days`,
              )
              .join(' · ')}
            .
          </p>
        )}
    </div>
  )
}

function ActivityFilters({
  filters,
  onChange,
  range,
  onRangeChange,
  onReset,
  liveRefresh,
  onLiveRefreshChange,
}: {
  filters: ModeratorFilters
  onChange: (update: (current: ModeratorFilters) => ModeratorFilters) => void
  range?: ModeratorRange
  onRangeChange: (range: ModeratorRange) => void
  onReset: () => void
  liveRefresh: boolean
  onLiveRefreshChange: (enabled: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [rangeResetCount, setRangeResetCount] = useState(0)
  const canLiveRefresh = supportsModeratorLiveRefresh(filters.period)
  const isLiveRefreshing = canLiveRefresh && liveRefresh
  const groups = [
    { title: 'Report activities', types: Object.entries(ACTIVITY_TITLES) },
    {
      title: 'Moderation events',
      types: Object.entries(EVENT_TITLES).filter(([value]) =>
        value.startsWith('tools.ozone.moderation.defs#'),
      ),
    },
  ]
  return (
    <div aria-label="Activity filters" className="space-y-2">
      <ModeratorDateRangePicker
        key={rangeResetCount}
        period={filters.period}
        range={range}
        onRangeChange={onRangeChange}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ActionButton
          appearance="outlined"
          size="sm"
          aria-expanded={open}
          aria-controls="moderator-activity-filters"
          onClick={() => setOpen((value) => !value)}
        >
          <FunnelIcon className="mr-1 h-4 w-4" />
          Activity types ·{' '}
          {filters.types.length
            ? `${filters.types.length} selected`
            : 'All types'}
        </ActionButton>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
          <ActionButton
            appearance="outlined"
            size="sm"
            onClick={() => {
              setRangeResetCount((count) => count + 1)
              onReset()
            }}
          >
            Reset
          </ActionButton>
          <ActionButton
            appearance={isLiveRefreshing ? 'primary' : 'outlined'}
            size="sm"
            aria-label="Live refresh"
            aria-pressed={isLiveRefreshing}
            disabled={!canLiveRefresh}
            title={
              !canLiveRefresh
                ? 'Live refresh is unavailable for this date range'
                : liveRefresh
                  ? 'Pause live refresh'
                  : 'Enable live refresh'
            }
            onClick={() => onLiveRefreshChange(!liveRefresh)}
          >
            <ArrowPathIcon
              className={`h-5 w-5 ${isLiveRefreshing ? 'motion-safe:animate-spin motion-safe:[animation-duration:3s]' : ''}`}
              aria-hidden="true"
            />
          </ActionButton>
        </div>
      </div>
      {open && (
        <Card id="moderator-activity-filters" className="px-5 py-3">
          <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
            Activity types filter the history only. Summary stats cover all
            activity types and all queues for the selected period.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            {groups.map(({ title, types }, index) => (
              <fieldset
                key={title}
                className={index === 1 ? 'sm:col-span-2' : ''}
              >
                <legend className="mb-2 font-medium text-gray-700 dark:text-gray-100">
                  {title}
                </legend>
                <div
                  className={index === 1 ? 'grid gap-x-4 sm:grid-cols-2' : ''}
                >
                  {types.map(([value, label]) => (
                    <Checkbox
                      key={value}
                      id={`activity-type-${value}`}
                      className="flex items-center"
                      label={label}
                      checked={filters.types.includes(value)}
                      onChange={(event) =>
                        onChange((current) => ({
                          ...current,
                          types: event.target.checked
                            ? [...current.types, value]
                            : current.types.filter((type) => type !== value),
                        }))
                      }
                    />
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}

function ModeratorActivityHistory({
  params,
  period,
  liveRefresh,
  onCurrentPeriod,
}: {
  params: ActivityParams
  period: ModeratorFilters['period']
  liveRefresh: boolean
  onCurrentPeriod: () => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const query = useModeratorActivity(params, period, container, liveRefresh)
  if (activityAccessDenied(query.error))
    return (
      <p role="alert">
        You do not have access to this moderator activity. Contact an admin if
        you need access.
      </p>
    )
  const busy = query.loading || query.loadingOlder || query.refreshing
  return (
    <div ref={container} className="space-y-3">
      {query.rolledOver && (
        <p role="status">
          A new UTC day has started. Your current review is preserved.{' '}
          <button type="button" className={linkClass} onClick={onCurrentPeriod}>
            Show current period
          </button>
        </p>
      )}
      {query.loading && <p role="status">Loading activity…</p>}
      {!!query.error && (
        <p role="alert">
          Activity may be out of date. Could not load activity.{' '}
          <button
            type="button"
            disabled={busy}
            className={linkClass}
            onClick={() => query.refresh()}
          >
            Retry
          </button>
        </p>
      )}
      {!query.loading && !query.error && !query.rows.length && (
        <p>No activity matches these filters.</p>
      )}
      <ActivityStream rows={query.rows} />
      {query.cursor && (
        <LoadMoreButton disabled={busy} onClick={() => query.loadOlder()}>
          {query.loadingOlder ? 'Loading…' : 'Load older activity'}
        </LoadMoreButton>
      )}
    </div>
  )
}

const activityDateFormatter = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
})

export function ActivityStream({ rows }: { rows: ActivityRow[] }) {
  if (!rows.length) return null
  return (
    <ModToolProvider>
      <div aria-label="Moderator activity" className="space-y-5">
        {rows.map((row) => (
          <article
            key={activityIdentity(row)}
            data-activity-id={activityIdentity(row)}
          >
            {row.event ? (
              <ModEventItem
                modEvent={row.event}
                showContentDetails={false}
                showContentAuthor={false}
                showContentPreview={false}
                useUtc
                context={<ActivityContext row={row} />}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-gray-500 dark:text-gray-50">
                  <p>
                    <span className="text-blue-400">
                      {ACTIVITY_TITLES[row.type] ??
                        EVENT_TITLES[row.type] ??
                        row.type.split('#').at(-1)}
                    </span>
                    <i>
                      {' '}
                      at{' '}
                      <time dateTime={row.createdAt}>
                        {activityDateFormatter.format(new Date(row.createdAt))}{' '}
                        UTC
                      </time>
                    </i>
                  </p>
                  <ActivityContext row={row} />
                </div>
                <Card className="space-y-2">
                  {row.activity ? (
                    <ActivityItem activity={row.activity} />
                  ) : (
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      By {row.createdBy}. Activity details are unavailable.
                    </p>
                  )}
                  {row.activity?.publicNote && (
                    <div>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Public note
                      </p>
                      <TextWithLinks text={row.activity.publicNote} />
                    </div>
                  )}
                  {row.type === 'closeActivity' && (
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      {row.actionEventId
                        ? 'Linked to action'
                        : row.activity?.meta?.resolution === 'noAction'
                          ? 'No action'
                          : 'Outcome unknown'}
                    </p>
                  )}
                  {row.actionEventId && (
                    <Link
                      target="_blank"
                      rel="noopener noreferrer"
                      prefetch={false}
                      className={`inline-block text-sm ${linkClass}`}
                      href={`/events/${row.actionEventId}`}
                    >
                      Linked action #{row.actionEventId}
                    </Link>
                  )}
                </Card>
              </>
            )}
          </article>
        ))}
      </div>
    </ModToolProvider>
  )
}

function ActivityContext({ row }: { row: ActivityRow }) {
  const subjectHref = row.subject?.startsWith('did:')
    ? `/repositories/${row.subject}`
    : row.subject?.startsWith('at://')
      ? `/repositories/${row.subject.slice(5)}`
      : undefined
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
      <span className="text-gray-500 dark:text-gray-400">
        {row.source === 'event' ? 'Moderation event' : 'Report activity'}
      </span>
      {row.reportId ? (
        <Link
          target="_blank"
          rel="noopener noreferrer"
          prefetch={false}
          href={reportReviewHref(row.reportId)}
          className={linkClass}
        >
          Report #{row.reportId}
        </Link>
      ) : subjectHref ? (
        <Link
          target="_blank"
          rel="noopener noreferrer"
          prefetch={false}
          href={subjectHref}
          className={`max-w-64 truncate ${linkClass}`}
          title={row.subject}
        >
          {row.event?.subjectHandle
            ? `@${row.event.subjectHandle}`
            : row.subject}
        </Link>
      ) : (
        <span className="max-w-64 truncate" title={row.subject}>
          {row.subject ?? 'Subject unavailable'}
        </span>
      )}
      {row.source === 'event' && !row.event && (
        <Link
          target="_blank"
          rel="noopener noreferrer"
          prefetch={false}
          href={`/events/${row.id}`}
          className={linkClass}
        >
          Event #{row.id}
        </Link>
      )}
    </div>
  )
}
