import { useLabelerAgent } from '@/shell/ConfigurationContext'
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect, useState, type RefObject } from 'react'
import {
  activityParams,
  fetchModeratorStats,
  moderatorStatsParams,
  supportsModeratorLiveRefresh,
  type ModeratorFilters,
  type ModeratorRange,
} from './moderatorActivity'

let nextSession = 0
const sessions = new WeakMap<object, number>()
function sessionForAgent(agent: object) {
  let session = sessions.get(agent)
  if (session === undefined) {
    session = ++nextSession
    sessions.set(agent, session)
  }
  return session
}

export function useModeratorActivity(
  filters: ModeratorFilters,
  range: ModeratorRange,
  container: RefObject<HTMLDivElement | null>,
  liveRefresh: boolean,
) {
  const agent = useLabelerAgent()
  const client = useQueryClient()
  // Isolate private history when credentials or the configured server change.
  const session = sessionForAgent(agent)
  const params = activityParams(filters, range)
  const queryKey = ['moderatorActivity', session, params] as const
  const query = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam, signal }) =>
      (
        await agent.tools.ozone.report.queryModeratorActivity(
          { ...params, cursor: pageParam },
          { signal },
        )
      ).data,
    getNextPageParam: (page) => page.cursor,
    cacheTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const [now, setNow] = useState(Date.now)
  const endTime = Date.parse(range.endDate)
  const tracksUtcRollover =
    filters.period !== 'TimeBlock' && filters.period !== 'Custom'
  const canPoll = liveRefresh && supportsModeratorLiveRefresh(filters.period)
  const rolledOver = tracksUtcRollover && now >= endTime
  const pageCount = query.data?.pages.length ?? 0
  const { refetch, isFetching, isError } = query
  useEffect(() => {
    if (!tracksUtcRollover && !canPoll) return
    const timer = setInterval(() => {
      const time = Date.now()
      if (tracksUtcRollover) setNow(time)
      const root = container.current
      const scroller = root?.closest('[data-analytics-scroll]')
      if (
        !canPoll ||
        time >= endTime ||
        document.visibilityState !== 'visible' ||
        pageCount !== 1 ||
        isFetching ||
        isError ||
        !root ||
        root.querySelector('details[open]') ||
        root.querySelector('[data-activity-id] :focus') ||
        (scroller?.scrollTop ?? window.scrollY) > 50
      )
        return
      void refetch()
    }, 30_000)
    return () => clearInterval(timer)
  }, [
    tracksUtcRollover,
    canPoll,
    endTime,
    pageCount,
    isFetching,
    isError,
    container,
    refetch,
  ])

  return {
    rows: query.data?.pages.flatMap((page) => page.rows) ?? [],
    cursor: query.hasNextPage,
    loading: query.isLoading,
    loadingOlder: query.isFetchingNextPage,
    refreshing:
      query.isFetching && !query.isLoading && !query.isFetchingNextPage,
    error: query.error,
    updatedAt: query.dataUpdatedAt,
    rolledOver,
    refresh: () => client.resetQueries({ queryKey, exact: true }),
    loadOlder: () => query.fetchNextPage(),
  }
}

export function useModeratorStats(moderatorDid: string, range: ModeratorRange) {
  const agent = useLabelerAgent()
  const params = moderatorStatsParams(moderatorDid, range)
  return useQuery({
    queryKey: ['moderatorStats', sessionForAgent(agent), params],
    queryFn: ({ signal }) =>
      fetchModeratorStats(
        params,
        async (page) => {
          const { data } = await agent.tools.ozone.report.getHistoricalStats(
            page,
            {
              signal,
            },
          )
          return data
        },
        signal,
      ),
    refetchInterval: 5 * 60 * 1000,
    cacheTime: 0,
  })
}
