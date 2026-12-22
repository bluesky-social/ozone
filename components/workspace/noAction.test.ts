import type { Agent } from '@atproto/api'
import { describe, expect, it, vi } from 'vitest'
import { MOD_EVENTS } from '@/mod-event/constants'
import { getNoActionSubjects, requiresNoActionCheck } from './noAction'

function mockAgent(tagged: string[] = []) {
  const getSubjects = vi.fn(async ({ subjects }: { subjects: string[] }) => ({
    data: {
      subjects: subjects.map((subject) => ({
        subject,
        status: tagged.includes(subject) ? { tags: ['no-action'] } : undefined,
      })),
    },
  }))
  const agent = {
    tools: { ozone: { moderation: { getSubjects } } },
  } as unknown as Agent
  return { agent, getSubjects }
}

describe('Workspace no-action checks', () => {
  const protectedAccount = 'did:plc:protected'
  const protectedPost = 'at://did:plc:author/app.bsky.feed.post/blocked'
  const ownedPost = `at://${protectedAccount}/app.bsky.feed.post/one`
  const ownedMessage = `at://${protectedAccount}/chat.bsky.convo.message/two`
  const otherAccount = 'did:plc:other'

  it('allows only comments, escalations, and priority changes', () => {
    const permitted = Object.values(MOD_EVENTS).filter(
      (eventType) => !requiresNoActionCheck(eventType),
    )
    expect(new Set(permitted)).toEqual(
      new Set([
        MOD_EVENTS.COMMENT,
        MOD_EVENTS.ESCALATE,
        MOD_EVENTS.SET_PRIORITY,
      ]),
    )
    expect(
      requiresNoActionCheck('tools.ozone.moderation.defs#futureEvent'),
    ).toBe(true)
  })

  it('checks direct tags and the owning account even when it is outside the batch', async () => {
    const { agent, getSubjects } = mockAgent([protectedAccount, protectedPost])
    const subjects = [otherAccount, protectedPost, ownedPost, ownedMessage]

    await expect(getNoActionSubjects(agent, subjects)).resolves.toEqual([
      protectedPost,
      ownedPost,
      ownedMessage,
    ])
    expect(getSubjects).toHaveBeenCalledOnce()
    expect(getSubjects).toHaveBeenCalledWith({
      subjects: [...subjects, 'did:plc:author', protectedAccount],
    })
  })

  it('checks every chunk before allowing an untagged batch', async () => {
    const subjects = Array.from({ length: 55 }, (_, i) => `did:plc:actor${i}`)
    const { agent, getSubjects } = mockAgent()

    await expect(getNoActionSubjects(agent, subjects)).resolves.toEqual([])
    expect(
      getSubjects.mock.calls.map(([input]) => input.subjects.length),
    ).toEqual([50, 5])
  })

  it('stops submission if the check cannot verify an owning account', async () => {
    const { agent, getSubjects } = mockAgent()
    getSubjects.mockResolvedValueOnce({ data: { subjects: [] } })
    await expect(getNoActionSubjects(agent, [ownedPost])).rejects.toThrow(
      'Could not check Workspace for no-action tags.',
    )

    getSubjects.mockRejectedValueOnce(new Error('Unavailable'))
    await expect(getNoActionSubjects(agent, [ownedPost])).rejects.toThrow(
      'Could not check Workspace for no-action tags.',
    )
  })
})
