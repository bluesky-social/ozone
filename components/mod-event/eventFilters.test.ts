import { describe, expect, it } from 'vitest'
import {
  getHasEventFilter,
  getTakedownHistoryFilters,
  initialListState,
} from './useModEventList'

describe('getHasEventFilter', () => {
  it('is false for the default list state', () => {
    expect(getHasEventFilter(initialListState)).toBe(false)
  })

  it('ignores the subject and sort order', () => {
    expect(
      getHasEventFilter({
        ...initialListState,
        subject: 'at://did:plc:alice/app.bsky.feed.post/1',
        oldestFirst: true,
      }),
    ).toBe(false)
  })

  it('is true for event filters', () => {
    expect(getHasEventFilter({ ...initialListState, withStrike: true })).toBe(
      true,
    )
    expect(
      getHasEventFilter({ ...initialListState, createdBy: 'did:plc:mod' }),
    ).toBe(true)
    const takedowns = getTakedownHistoryFilters('did:plc:alice', false)
    expect(getHasEventFilter({ ...initialListState, ...takedowns })).toBe(true)
  })
})
