import { isValidNsid } from '@atproto/syntax'
import { groupedReasonTypes, reasonTypeOptions } from '@/reports/helpers/getType'

const appealReasons = [
  ...groupedReasonTypes.Appeal,
  'com.atproto.moderation.defs#reasonAppeal',
]

function isReportReasonId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const [nsid, fragment, ...rest] = value.split('#')
  return (
    isValidNsid(nsid) &&
    !rest.length &&
    (fragment === undefined || /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(fragment))
  )
}

export function parseReportClosureExclusions(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every(isReportReasonId)) {
    throw new Error('Enter a full report reason ID on each line.')
  }
  return Array.from(new Set(value))
}

export function getReportClosureReasons(
  configuredExclusions: readonly string[] = [],
  labelerReasonTypes: readonly string[] = Object.keys(reasonTypeOptions),
) {
  const excluded = new Set([...appealReasons, ...configuredExclusions])
  const eligibleActionedReasons = Array.isArray(labelerReasonTypes)
    ? Array.from(new Set(labelerReasonTypes)).filter(
        (reason): reason is string =>
          isReportReasonId(reason) && !appealReasons.includes(reason),
      )
    : []
  return {
    excludedReasons: Array.from(excluded),
    eligibleActionedReasons,
    eligibleNoActionReasons: eligibleActionedReasons.filter(
      (reason) => !excluded.has(reason),
    ),
  }
}
