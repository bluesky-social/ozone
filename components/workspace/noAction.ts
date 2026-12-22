import { chunkArray, getDidFromUri, isValidDid } from '@/lib/util'
import { MOD_EVENTS } from '@/mod-event/constants'
import { hasNoActionTag } from '@/subject/NoActionWarning'
import type { Agent } from '@atproto/api'

export const noActionWorkspaceMessage =
  'A subject in Workspace has a no-action tag or belongs to an account that does. Remove protected subjects from Workspace and re-evaluate the entire batch before trying again.'

const allowedActions = new Set<string>([
  MOD_EVENTS.COMMENT,
  MOD_EVENTS.ESCALATE,
  MOD_EVENTS.SET_PRIORITY,
])

export const requiresNoActionCheck = (eventType: string) =>
  !allowedActions.has(eventType)

const lookupError =
  'Could not check Workspace for no-action tags. Try again before submitting the batch.'

export async function getNoActionSubjects(
  agent: Agent,
  subjects: string[],
): Promise<string[]> {
  const targets = subjects.map((subject) => ({
    subject,
    owner: isValidDid(subject) ? subject : getDidFromUri(subject),
  }))
  if (targets.some(({ owner }) => !isValidDid(owner))) {
    throw new Error(lookupError)
  }

  // Request owners explicitly so the check also works for deleted records
  // and subjects whose response does not include an embedded account view.
  const ids = [...new Set([...subjects, ...targets.map(({ owner }) => owner)])]
  const tagged = new Set<string>()
  try {
    for (const chunk of chunkArray(ids, 50)) {
      const { data } = await agent.tools.ozone.moderation.getSubjects({
        subjects: chunk,
      })
      const views = new Map(data.subjects.map((view) => [view.subject, view]))
      for (const id of chunk) {
        const view = views.get(id)
        if (!view) throw new Error(lookupError)
        if (hasNoActionTag(view.status)) tagged.add(id)
      }
    }
  } catch (cause) {
    throw new Error(lookupError, { cause })
  }

  return targets
    .filter(({ subject, owner }) => tagged.has(subject) || tagged.has(owner))
    .map(({ subject }) => subject)
}
