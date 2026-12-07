import { describe, expect, it } from 'vitest'

import { getReportedEarlierVersionCid, PostVersion } from './postVersions'

const versions = ['v1', 'v2', 'v3'].map((cid) => ({ cid }) as PostVersion)

describe('getReportedEarlierVersionCid', () => {
  it('is undefined when no earlier version was reported', () => {
    expect(getReportedEarlierVersionCid(versions, undefined)).toBeUndefined()
    expect(
      getReportedEarlierVersionCid(versions, new Map([['v3', 5]])),
    ).toBeUndefined()
  })

  it('picks the most recent reported earlier version', () => {
    expect(
      getReportedEarlierVersionCid(
        versions,
        new Map([
          ['v1', 10],
          ['v2', 1],
          ['v3', 4],
        ]),
      ),
    ).toBe('v2')
  })
})
