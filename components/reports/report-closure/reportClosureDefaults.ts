import type {
  ToolsOzoneModerationEmitEvent,
  ToolsOzoneReportCloseReports,
} from '@atproto/api'
import type { NoActionOptions } from '@/setting/report-closure/reportClosureConfig'

const ownedSubjectTypes = [
  'account',
  'record',
  'message',
  'conversation',
] as const

export function getTakedownReportAction(
  eligibleReasons: readonly string[],
  reasons: readonly string[],
  includeAllOwned: boolean,
  currentReport?: { id: number; reportType: string },
  subjectTypes?: ToolsOzoneModerationEmitEvent.ReportAction['subjectTypes'],
): ToolsOzoneModerationEmitEvent.ReportAction | undefined {
  const types = reasons.filter((reason) => eligibleReasons.includes(reason))
  if (!types.length) return undefined
  return {
    types,
    subjectTypes: includeAllOwned
      ? (subjectTypes ?? [...ownedSubjectTypes])
      : undefined,
    ids:
      currentReport && types.includes(currentReport.reportType)
        ? [currentReport.id]
        : undefined,
  }
}

export function getOtherReportsClosure(
  eligibleReasons: readonly string[],
  subject: string,
  includeAllOwned: boolean,
  actionedReasons: readonly string[],
  currentMessageReport?: { id: number; reportType: string },
  options?: NoActionOptions,
): ToolsOzoneReportCloseReports.InputSchema | undefined {
  const allowedReasons = options?.reportTypes
  const excludedReportTypes = Array.from(
    new Set([
      ...actionedReasons,
      ...(currentMessageReport ? [currentMessageReport.reportType] : []),
      ...(options?.excludedReportTypes ?? []),
    ]),
  )
  const reportTypes = eligibleReasons.filter(
    (reason) =>
      !excludedReportTypes.includes(reason) &&
      (!allowedReasons || allowedReasons.includes(reason)),
  )
  if (!reportTypes.length) return undefined
  return {
    subject,
    includeAllOwned,
    reportTypes,
    excludedReportTypes,
    // The endpoint uses this report to scope the lookup to its conversation.
    reportId: currentMessageReport?.id,
  }
}

export function getNoActionReasonsForRule(
  eligibleReasons: readonly string[],
  excludedReasons: readonly string[] | undefined,
  options?: NoActionOptions,
) {
  if (!options?.excludedReportTypes?.length) {
    return { eligibleReasons, excludedReasons }
  }
  const excluded = new Set([
    ...(excludedReasons ?? []),
    ...options.excludedReportTypes,
  ])
  return {
    eligibleReasons: eligibleReasons.filter((reason) => !excluded.has(reason)),
    excludedReasons: Array.from(excluded),
  }
}
