'use client'
import { useModeratorProfile } from '@/common/profileStatus/ModeratorBadge'
import { REPORT_CATEGORIES } from '@/reports/stats'
import { OverviewActivity } from '@/reports/stats/OverviewActivity'
import { OverviewStats } from '@/reports/stats/OverviewStats'
import { ReportTypePanels } from '@/reports/stats/ReportTypePanels'
import { QueueAging } from '@/reports/stats/QueueAging'
import { QueueStatsTable } from '@/reports/stats/QueueStatsTable'
import { StatsTable } from '@/reports/stats/StatsTable'
import { ModeratorAnalytics } from '@/reports/ModeratorAnalytics'
import {
  readModeratorFilters,
  utcToday,
  writeModeratorFilters,
  type ModeratorFilters,
} from '@/reports/moderatorActivity'
import { usePermission } from '@/shell/ConfigurationContext'
import {
  getStatsWindow,
  STATS_PERIODS,
  StatsPeriod,
  StatsWindow,
} from '@/reports/stats/statsWindow'
import { useStatsWindow } from '@/reports/stats/useStatsWindow'
import { useLiveStats } from '@/reports/stats/useReportStats'
import { Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/react'
import { ArrowLeftIcon } from '@heroicons/react/24/solid'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useInterval, useTitle } from 'react-use'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

const ANALYTICS_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'queues', label: 'Queues' },
  { key: 'categories', label: 'Categories' },
]

export function AnalyticsPageContent() {
  useTitle('Analytics')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const panels = useRef<HTMLDivElement>(null)
  const canViewModeratorActivity = usePermission('canViewModeratorActivity')
  const tabs = canViewModeratorActivity
    ? [...ANALYTICS_TABS, { key: 'moderators', label: 'Moderators' }]
    : ANALYTICS_TABS
  const moderatorsActive = searchParams.get('tab') === 'moderators'
  const selectedTab = Math.max(
    0,
    tabs.findIndex((tab) => tab.key === searchParams.get('tab')),
  )
  const selectTab = (index: number) => {
    const params = new URLSearchParams(searchParams)
    params.set('tab', tabs[index].key)
    router.push(`${pathname}?${params.toString()}`, { scroll: false })
  }
  const [dashboardPeriod, setDashboardPeriod] = useState<StatsPeriod>('Today')
  const [initialReviewTime] = useState(Date.now)
  const [reviewTimes, setReviewTimes] = useState<
    Partial<Record<ModeratorFilters['period'], number>>
  >({})
  const moderatorFilters = useMemo(
    () => readModeratorFilters(searchParams),
    [searchParams],
  )
  useEffect(() => {
    if (!moderatorsActive || moderatorFilters.period !== 'TimeBlock') return

    const url = new URL(window.location.href)
    if (
      url.pathname !== pathname ||
      url.searchParams.get('tab') !== 'moderators' ||
      !url.searchParams.has('period') ||
      readModeratorFilters(url.searchParams).period !== 'TimeBlock'
    )
      return

    url.searchParams.delete('period')
    window.history.replaceState(null, '', url)
  }, [moderatorsActive, moderatorFilters.period, pathname, searchParams])
  const updateModeratorFilters = useCallback(
    (update: (current: ModeratorFilters) => ModeratorFilters) => {
      if (window.location.pathname !== pathname) return
      const params = new URLSearchParams(window.location.search)
      if (params.get('tab') !== 'moderators') return
      const current = readModeratorFilters(params)
      const next = update(current)
      if (next === current) return
      const search = writeModeratorFilters(params, next).toString()
      if (search !== params.toString()) {
        window.history.pushState(
          null,
          '',
          `${pathname}?${search}${window.location.hash}`,
        )
      }
    },
    [pathname],
  )
  const [today, setToday] = useState(utcToday)
  useInterval(() => setToday(utcToday()), 60_000)
  const dashboardWindow = useMemo(
    () => getStatsWindow(dashboardPeriod, today),
    [dashboardPeriod, today],
  )
  const { data: currentStats } = useLiveStats(undefined, {
    enabled: !moderatorsActive,
  })

  if (moderatorsActive && !canViewModeratorActivity)
    return (
      <div className="p-6">
        <p role="alert">Moderator activity is available to admins only.</p>
        <Link className="text-blue-600 hover:underline" href="/analytics">
          Back to Analytics
        </Link>
      </div>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden text-gray-900 dark:text-gray-100">
      <div className="flex shrink-0 flex-col justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6 lg:px-8">
        {moderatorsActive && moderatorFilters.moderatorDid ? (
          <ModeratorHeading
            did={moderatorFilters.moderatorDid}
            href={`${pathname}?${writeModeratorFilters(searchParams, {
              ...moderatorFilters,
              moderatorDid: '',
            }).toString()}`}
            onBack={() => panels.current?.scrollTo({ top: 0 })}
          />
        ) : (
          <h1 className="text-xl font-semibold">Analytics</h1>
        )}
        <div className="flex h-9 items-center justify-end gap-3">
          {!moderatorsActive && (
            <>
              {dashboardPeriod === 'Today' && currentStats?.lastUpdated && (
                <span
                  data-cy="stats-updated-at"
                  className="min-w-0 truncate text-xs text-gray-500 dark:text-gray-400"
                  title={new Date(currentStats.lastUpdated).toLocaleString()}
                >
                  Updated{' '}
                  {new Date(currentStats.lastUpdated).toLocaleTimeString(
                    undefined,
                    { hour: 'numeric', minute: '2-digit' },
                  )}
                </span>
              )}
              <div
                role="group"
                aria-label="Statistics period"
                className="flex shrink-0 rounded-full bg-gray-100 p-1 dark:bg-slate-800"
              >
                {STATS_PERIODS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={dashboardPeriod === value}
                    title={value === 'QTD' ? 'Quarter to date' : undefined}
                    onClick={() => setDashboardPeriod(value)}
                    className={`rounded-full px-3 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500 sm:px-4 ${dashboardPeriod === value ? 'bg-white font-semibold text-gray-900 shadow-sm dark:bg-slate-600 dark:text-gray-100' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100'}`}
                  >
                    {value}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <TabGroup
        selectedIndex={selectedTab}
        onChange={selectTab}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabList
          aria-label="Analytics views"
          className="mx-4 flex shrink-0 gap-6 overflow-x-auto border-b border-gray-200 dark:border-slate-700 sm:mx-6 lg:mx-8"
        >
          {tabs.map(({ key, label }) => (
            <Tab
              key={key}
              className="whitespace-nowrap border-b-[3px] border-transparent pb-3 pt-1 text-[15px] font-medium tracking-tight text-gray-500 hover:text-gray-900 data-[selected]:border-blue-600 data-[selected]:font-semibold data-[selected]:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500 dark:text-gray-400 dark:hover:text-gray-100 dark:data-[selected]:border-blue-400 dark:data-[selected]:text-gray-100"
            >
              {label}
            </Tab>
          ))}
        </TabList>
        <TabPanels
          ref={panels}
          data-analytics-scroll
          className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6 lg:px-8"
        >
          <TabPanel className="[&:focus:not(:focus-visible)]:outline-none">
            <Overview window={dashboardWindow} />
          </TabPanel>
          <TabPanel className="[&:focus:not(:focus-visible)]:outline-none">
            <QueueStatsTable window={dashboardWindow} />
          </TabPanel>
          <TabPanel className="[&:focus:not(:focus-visible)]:outline-none">
            <StatsTable
              grouping="category"
              groups={REPORT_CATEGORIES}
              window={dashboardWindow}
            />
          </TabPanel>
          {canViewModeratorActivity && (
            <TabPanel className="[&:focus:not(:focus-visible)]:outline-none">
              <ModeratorAnalytics
                filters={moderatorFilters}
                onChange={updateModeratorFilters}
                reviewTime={
                  reviewTimes[moderatorFilters.period] ?? initialReviewTime
                }
                onReviewTimeChange={(period, time) =>
                  setReviewTimes((previous) => ({
                    ...previous,
                    [period]: time,
                  }))
                }
              />
            </TabPanel>
          )}
        </TabPanels>
      </TabGroup>
    </div>
  )
}

function ModeratorHeading({
  did,
  href,
  onBack,
}: {
  did: string
  href: string
  onBack: () => void
}) {
  const { data: profile } = useModeratorProfile(did)
  const name = profile?.displayName || profile?.handle || did
  return (
    <div className="flex min-w-0 items-center gap-4">
      <Link
        href={href}
        scroll={false}
        onClick={onBack}
        aria-label="Back to moderators"
        className="shrink-0 text-gray-700 dark:text-gray-100"
      >
        <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" />
      </Link>
      <h1 className="truncate text-xl font-semibold" title={name}>
        {name}
      </h1>
    </div>
  )
}

function Overview({ window }: { window: StatsWindow }) {
  const data = useStatsWindow(window)
  return (
    <>
      <div className="mb-6">
        <OverviewStats {...data} periodLabel={window.label} mode="trends" />
        <Link
          href="/analytics/detail?grouping=aggregate"
          className="mt-3 inline-block text-sm text-blue-600 hover:underline dark:text-blue-400"
        >
          View aggregate details
        </Link>
      </div>
      <OverviewActivity window={window} data={data} />
      <ReportTypePanels window={window} />
      <QueueAging />
    </>
  )
}
