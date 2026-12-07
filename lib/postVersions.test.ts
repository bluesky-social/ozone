import { describe, expect, it } from 'vitest'

import {
  formatReportCount,
  getReportedEarlierVersionCid,
  PostVersion,
} from './postVersions'

const versions = ['v1', 'v2', 'v3'].map((cid) => ({ cid }) as PostVersion)

function reports(counts: [string, number][], isPartial = false) {
  return { counts: new Map(counts), isPartial }
}

describe('getReportedEarlierVersionCid', () => {
  it('is undefined when no earlier version was reported', () => {
    expect(getReportedEarlierVersionCid(versions, undefined)).toBeUndefined()
    expect(
      getReportedEarlierVersionCid(versions, reports([['v3', 5]])),
    ).toBeUndefined()
  })

  it('picks the most recent reported earlier version', () => {
    expect(
      getReportedEarlierVersionCid(
        versions,
        reports([
          ['v1', 10],
          ['v2', 1],
          ['v3', 4],
        ]),
      ),
    ).toBe('v2')
  })
})

describe('formatReportCount', () => {
  it('marks only the current version when counts are partial', () => {
    const partial = reports(
      [
        ['v1', 3],
        ['v3', 497],
      ],
      true,
    )
    expect(formatReportCount(partial, versions, 'v1')).toBe('3 reports')
    expect(formatReportCount(partial, versions, 'v3')).toBe('497+ reports')
    expect(formatReportCount(reports([['v3', 1]]), versions, 'v3')).toBe(
      '1 report',
    )
  })
})
