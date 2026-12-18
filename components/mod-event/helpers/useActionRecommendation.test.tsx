import type { Agent } from '@atproto/api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useActionRecommendation } from './useActionRecommendation'

const mocks = vi.hoisted(() => ({
  activeStrikeCount: 0,
}))

vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({
    isLoading: false,
    error: null,
    data: {
      totalStrikeCount: mocks.activeStrikeCount,
      activeStrikeCount: mocks.activeStrikeCount,
      events: [],
    },
  }),
}))

vi.mock('@/lib/constants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/constants')>()),
  STRIKE_TO_SUSPENSION_DURATION_IN_HOURS: { 4: 72, 8: 168, 16: Infinity },
}))

const HOUR_MS = 60 * 60 * 1000
const inHours = (hours: number) =>
  new Date(Date.now() + hours * HOUR_MS).toISOString()

const useRecommendation = ({
  currentStrikes,
  strikesToAdd,
  accountSuspendUntil,
}: {
  currentStrikes: number
  strikesToAdd: number
  accountSuspendUntil?: string
}) => {
  mocks.activeStrikeCount = currentStrikes
  const { getRecommendedAction } = useActionRecommendation(
    {} as Agent,
    'at://did:plc:alice/app.bsky.feed.post/1',
  )
  return getRecommendedAction(
    strikesToAdd,
    { name: 'sev-2', strikeCount: strikesToAdd },
    'Policy One',
    false,
    accountSuspendUntil,
  )
}

describe('useActionRecommendation getRecommendedAction', () => {
  beforeEach(() => {
    mocks.activeStrikeCount = 0
  })

  // TS-301: a suspended account that gets more strikes within its current
  // tier must be suspended again, restarting the suspension from now
  it('restarts the suspension of a suspended account that stays in its tier', () => {
    const result = useRecommendation({
      currentStrikes: 5,
      strikesToAdd: 2,
      accountSuspendUntil: inHours(24),
    })

    expect(result).toMatchObject({
      totalStrikes: 7,
      thresholdCrossed: 4,
      isSuspensionRefresh: true,
      isPermanent: false,
      suspensionDurationInHours: 72,
    })
    expect(result?.message).toContain('suspension will restart for 3 days')
  })

  it('does not suspend an account past the threshold that is no longer suspended', () => {
    const result = useRecommendation({ currentStrikes: 5, strikesToAdd: 2 })

    expect(result?.thresholdCrossed).toBeUndefined()
    expect(result?.isSuspensionRefresh).toBe(false)
    expect(result?.message).toContain('No suspension recommended')
  })

  it('does not restart a suspension that has already ended', () => {
    const result = useRecommendation({
      currentStrikes: 5,
      strikesToAdd: 2,
      accountSuspendUntil: inHours(-1),
    })

    expect(result?.thresholdCrossed).toBeUndefined()
    expect(result?.isSuspensionRefresh).toBe(false)
  })

  it('does not restart a suspension when no strikes are added', () => {
    const result = useRecommendation({
      currentStrikes: 5,
      strikesToAdd: 0,
      accountSuspendUntil: inHours(24),
    })

    expect(result?.thresholdCrossed).toBeUndefined()
    expect(result?.isSuspensionRefresh).toBe(false)
  })

  it('suspends at the higher tier when a suspended account crosses a new threshold', () => {
    const result = useRecommendation({
      currentStrikes: 5,
      strikesToAdd: 4,
      accountSuspendUntil: inHours(24),
    })

    expect(result).toMatchObject({
      totalStrikes: 9,
      thresholdCrossed: 8,
      isSuspensionRefresh: false,
      suspensionDurationInHours: 168,
    })
  })

  it('suspends an account that crosses its first threshold', () => {
    const result = useRecommendation({ currentStrikes: 2, strikesToAdd: 2 })

    expect(result).toMatchObject({
      thresholdCrossed: 4,
      isSuspensionRefresh: false,
      suspensionDurationInHours: 72,
    })
  })
})
