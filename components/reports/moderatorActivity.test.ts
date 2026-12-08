import { describe, expect, it, vi } from 'vitest'
import {
  activityFilterError,
  activityParams,
  currentModeratorTimeBlock,
  fetchModeratorStats,
  formatModeratorDateTime,
  moderatorPresetRange,
  moderatorRange,
  moderatorRangeDuration,
  moderatorRangeFromDuration,
  moderatorStatsParams,
  moderatorSummaryDays,
  parseModeratorDateTime,
  readModeratorFilters,
  reportReviewHref,
  writeModeratorFilters,
} from './moderatorActivity'

const day = '2026-04-05'
describe('moderator review state', () => {
  it.each([
    ['Today', '2026-04-05'],
    ['7d', '2026-03-30'],
    ['30d', '2026-03-07'],
    ['QTD', '2026-04-01'],
  ] as const)(
    'uses the same UTC %s period for stats and activity',
    (period, start) => {
      const filters = readModeratorFilters(new URLSearchParams({ period }))
      const window = moderatorPresetRange(period, day)
      expect(moderatorStatsParams(filters.moderatorDid, window)).toMatchObject({
        startDate: `${start}T00:00:00.000Z`,
        endDate: '2026-04-05T00:00:00.000Z',
      })
      expect(activityParams(filters, window, 50)).toMatchObject({
        createdAfter: `${start}T00:00:00.000Z`,
        createdBefore: '2026-04-06T00:00:00.000Z',
      })
    },
  )

  it('includes the final UTC day across a year boundary', () => {
    const filters = readModeratorFilters(new URLSearchParams('period=Today'))
    expect(filters.period).toBe('Today')
    expect(
      activityParams(filters, moderatorPresetRange('Today', '2026-12-31'), 50),
    ).toMatchObject({
      createdAfter: '2026-12-31T00:00:00.000Z',
      createdBefore: '2027-01-01T00:00:00.000Z',
    })
  })

  it.each([
    [0, 0, 8],
    [7, 0, 8],
    [8, 8, 16],
    [15, 8, 16],
    [16, 16, 24],
    [23, 16, 24],
  ])('defaults at local hour %i to the %i–%i block', (hour, start, end) => {
    const filters = readModeratorFilters(new URLSearchParams())
    expect(filters.period).toBe('TimeBlock')
    expect(
      moderatorRange(filters, new Date(2026, 11, 1, hour).getTime()),
    ).toEqual({
      startDate: new Date(2026, 11, 1, start).toISOString(),
      endDate: new Date(2026, 11, 1, end).toISOString(),
    })
  })

  it('preserves local clock time across daylight saving when the unit is days', () => {
    const startDate = new Date(2026, 2, 7, 7, 30).toISOString()
    const endDate = new Date(2026, 2, 8, 7, 30).toISOString()
    expect(moderatorRangeFromDuration(startDate, 1, 'days')).toEqual({
      startDate,
      endDate,
    })
    expect(moderatorRangeDuration({ startDate, endDate })).toEqual({
      value: 1,
      unit: 'days',
    })
  })

  it('counts minutes and hours as elapsed time and preserves a selected unit', () => {
    const startDate = '2026-12-01T21:00:00.000Z'
    const range = {
      startDate,
      endDate: '2026-12-01T22:30:00.000Z',
    }
    expect(moderatorRangeFromDuration(startDate, 90, 'minutes')).toEqual(range)
    expect(moderatorRangeFromDuration(startDate, 1.5, 'hours')).toEqual(range)
    expect(moderatorRangeDuration(range, 'minutes')).toEqual({
      value: 90,
      unit: 'minutes',
    })
    expect(moderatorRangeDuration(range, 'days')).toEqual({
      value: 1.5,
      unit: 'hours',
    })
  })

  it.each([
    currentModeratorTimeBlock(new Date(2026, 2, 8, 0, 30).getTime()),
    {
      startDate: '2026-12-01T21:12:00.000Z',
      endDate: '2026-12-02T05:12:16.123Z',
    },
    {
      startDate: '2026-11-01T05:30:00.000Z',
      endDate: '2026-11-01T06:30:00.000Z',
    },
  ])(
    'round-trips the exact timestamps of $startDate through the picker',
    (range) => {
      const { value, unit } = moderatorRangeDuration(range)
      expect(
        moderatorRangeFromDuration(
          range.startDate,
          Number(value.toFixed(8)),
          unit,
        ),
      ).toEqual(range)
    },
  )

  it.each([
    [0, 'hours'],
    [0.5, 'days'],
    [-1, 'minutes'],
    [Infinity, 'hours'],
    [1e12, 'days'],
  ] as const)('rejects an invalid duration of %s %s', (value, unit) => {
    expect(
      moderatorRangeFromDuration('2026-12-01T00:00:00.000Z', value, unit),
    ).toBeUndefined()
  })

  it('retains the actor and activity types while replacing obsolete view and date filters', () => {
    const params = new URLSearchParams(
      'tab=moderators&view=live&activityRange=custom&activityStart=bad&activityEnd=bad&activityQueue=42&includeAutomated=true&moderatorDid=did:example:moderator',
    )
    const filters = {
      ...readModeratorFilters(params),
      types: ['noteActivity', 'tools.ozone.moderation.defs#modEventLabel'],
      period: '30d' as const,
    }
    const next = writeModeratorFilters(params, filters)
    expect(readModeratorFilters(next)).toEqual({
      ...filters,
      types: [...filters.types].sort(),
    })
    expect(next.get('tab')).toBe('moderators')
    expect(
      writeModeratorFilters(next, { ...filters, moderatorDid: '' }).has(
        'moderatorDid',
      ),
    ).toBe(false)
    for (const key of [
      'view',
      'activityRange',
      'activityStart',
      'activityEnd',
      'activityQueue',
      'includeAutomated',
    ])
      expect(next.has(key)).toBe(false)
  })

  it('keeps activity types out of moderator statistics', () => {
    const filters = readModeratorFilters(
      new URLSearchParams(
        'moderatorDid=did:example:moderator&activityQueue=42&includeAutomated=true&activityType=closeActivity',
      ),
    )
    const window = moderatorPresetRange('7d', day)
    const params = activityParams(filters, window, 50)
    expect(params).toMatchObject({
      types: ['closeActivity'],
    })
    expect(params).not.toHaveProperty('queueId')
    expect(params).not.toHaveProperty('includeAutomated')
    expect(moderatorStatsParams(filters.moderatorDid, window)).toEqual({
      moderatorDid: filters.moderatorDid,
      startDate: '2026-03-30T00:00:00.000Z',
      endDate: '2026-04-05T00:00:00.000Z',
      limit: 100,
    })
  })

  it('rejects too many activity types', () => {
    const filters = readModeratorFilters(new URLSearchParams())
    expect(activityFilterError(filters)).toBeUndefined()
    expect(
      activityFilterError({
        ...filters,
        types: Array.from({ length: 41 }, (_, i) => `type${i}`),
      }),
    ).toBe('Choose at most 40 activity types.')
  })

  it('preserves the directory queue across moderator selection without scoping stats or history', () => {
    const params = new URLSearchParams('tab=moderators&memberQueue=42')
    const filters = {
      ...readModeratorFilters(params),
      moderatorDid: 'did:example:moderator',
    }
    expect(filters.memberQueueId).toBe(42)
    const selected = writeModeratorFilters(params, filters)
    const directory = writeModeratorFilters(selected, {
      ...filters,
      moderatorDid: '',
    })
    expect(directory.get('memberQueue')).toBe('42')
    expect(
      activityParams(filters, moderatorPresetRange('Today', day), 50),
    ).not.toHaveProperty('queueId')
    expect(
      moderatorStatsParams(
        filters.moderatorDid,
        moderatorPresetRange('Today', day),
      ),
    ).not.toHaveProperty('queueId')
    expect(
      writeModeratorFilters(directory, {
        ...filters,
        memberQueueId: undefined,
      }).has('memberQueue'),
    ).toBe(false)
    for (const invalid of ['bad', '-1', '0', '1.2']) {
      expect(
        readModeratorFilters(new URLSearchParams({ memberQueue: invalid }))
          .memberQueueId,
      ).toBeUndefined()
    }
  })

  it('opens reports without automatic viewer registration', () => {
    expect(reportReviewHref(42)).toBe('/reports/42?activityReview=true')
  })

  it('keeps exact UTC history bounds and requests every overlapping summary day', () => {
    const query = new URLSearchParams({
      moderatorDid: 'did:example:moderator',
      period: 'Custom',
      rangeStart: '2026-11-29T22:00',
      rangeEnd: '2026-11-30T02:00',
    })
    const filters = readModeratorFilters(query)
    const window = moderatorRange(filters, Date.parse(day))!
    expect(activityParams(filters, window, 100)).toMatchObject({
      createdAfter: '2026-11-29T22:00:00.000Z',
      createdBefore: '2026-11-30T02:00:00.000Z',
      limit: 100,
    })
    expect(moderatorStatsParams(filters.moderatorDid, window)).toMatchObject({
      startDate: '2026-11-29T00:00:00.000Z',
      endDate: '2026-11-30T00:00:00.000Z',
    })
    expect(moderatorSummaryDays(window).days).toBe(2)
    expect(
      moderatorSummaryDays({ ...window, endDate: '2026-11-30T00:00:00.000Z' }),
    ).toEqual({
      firstDay: '2026-11-29',
      lastDay: '2026-11-29',
      days: 1,
    })

    const saved = writeModeratorFilters(query, { ...filters, range: window })
    expect(
      moderatorRange(readModeratorFilters(saved), Date.parse('2026-12-01')),
    ).toEqual(window)
    const reset = writeModeratorFilters(saved, {
      ...filters,
      period: 'TimeBlock',
    })
    expect(reset.has('period')).toBe(false)
    expect(reset.has('rangeStart')).toBe(false)
    expect(reset.has('rangeEnd')).toBe(false)
    expect(readModeratorFilters(reset).moderatorDid).toBe(filters.moderatorDid)
  })

  it.each([
    ['2026-02-30T08:00', '2026-03-01T09:00'],
    ['2026-11-30T18:00', '2026-11-30T17:00'],
    ['2026-11-30T18:00', '2026-11-30T18:00'],
    ['2026-11-30T18:00', ''],
  ])('rejects invalid custom bounds %s and %s', (rangeStart, rangeEnd) => {
    const filters = readModeratorFilters(
      new URLSearchParams({ period: 'Custom', rangeStart, rangeEnd }),
    )
    expect(moderatorRange(filters, Date.parse(day))).toBeUndefined()
  })

  it('reads every summary page using the same moderator and calendar dates', async () => {
    const stats = [{ date: '2026-04-05' }, { date: '2026-04-04' }]
    const getPage = vi
      .fn()
      .mockResolvedValueOnce({ stats: [stats[0]], cursor: 'next' })
      .mockResolvedValueOnce({ stats: [stats[1]] })
    const params = moderatorStatsParams(
      'did:example:moderator',
      moderatorPresetRange('7d', day),
    )
    expect(await fetchModeratorStats(params, getPage)).toEqual(stats)
    expect(getPage.mock.calls).toEqual([
      [{ ...params, cursor: undefined }],
      [{ ...params, cursor: 'next' }],
    ])
  })

  it('round-trips a UTC instant through the local date input', () => {
    const instant = '2026-11-30T02:00:00.000Z'
    const localValue = formatModeratorDateTime(instant)
    const localClock = new Date(localValue)
    expect(localClock.toISOString()).toBe(instant)
    expect(parseModeratorDateTime(localValue)).toBe(instant)
    expect(parseModeratorDateTime('2026-02-30T02:30')).toBeUndefined()
  })

  it('stops summary pagination when the range is superseded', async () => {
    const controller = new AbortController()
    const params = moderatorStatsParams(
      'did:example:moderator',
      moderatorPresetRange('7d', day),
    )
    const getPage = vi.fn(async () => {
      controller.abort()
      return { stats: [], cursor: 'next' }
    })
    await expect(
      fetchModeratorStats(params, getPage, controller.signal),
    ).rejects.toHaveProperty('name', 'AbortError')
    expect(getPage).toHaveBeenCalledTimes(1)
  })
})
