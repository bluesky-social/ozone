'use client'
import { Alert } from '@/common/Alert'
import { NoActionWarning } from '@/subject/NoActionWarning'
import { Loading } from '@/common/Loader'
import { PreviewCard } from '@/common/PreviewCard'
import { TextWithLinks } from '@/common/TextWithLinks'
import { ActionButton, ButtonPrimary, ButtonSecondary } from '@/common/buttons'
import { Checkbox, FormLabel, Select, Textarea } from '@/common/forms'
import {
  LabelList,
  LabelListEmpty,
  ModerationLabel,
} from '@/common/labels/List'
import { LabelSelector } from '@/common/labels/Selector'
import { isSelfLabel } from '@/common/labels/util'
import { ConfirmationModal } from '@/common/modals/confirmation'
import { useWorkspaceOpener } from '@/common/useWorkspaceOpener'
import { ConversationSubjectWarning } from '@/dms/ConversationSubjectWarning'
import { MessageActorMeta } from '@/dms/MessageActorMeta'
import { validSubjectString } from '@/lib/types'
import { getDidFromUri, parseAtUri } from '@/lib/util'
import { AgeAssuranceBadge } from '@/mod-event/AgeAssuranceStateBadge'
import { ModEventDetailsPopover } from '@/mod-event/DetailsPopover'
import { ModEventItem } from '@/mod-event/EventItem'
import { ModEventList } from '@/mod-event/EventList'
import { ModToolProvider } from '@/mod-event/ModToolContext'
import { MOD_EVENTS } from '@/mod-event/constants'
import {
  ActionPanelNames,
  hydrateModToolInfo,
  useEmitEvent,
} from '@/mod-event/helpers/emitEvent'
import { AutomatedBadge } from '@/reports/AutomatedBadge'
import { ActionDurationSelector } from '@/reports/ModerationForm/ActionDurationSelector'
import { ActionError } from '@/reports/ModerationForm/ActionError'
import { CloseOtherReportsCheckbox } from '@/reports/report-closure/CloseOtherReportsCheckbox'
import {
  ACCOUNT_SUBJECT,
  findReportClosureDefault,
} from '@/setting/report-closure/reportClosureConfig'
import { useReportClosureSettings } from '@/setting/report-closure/useReportClosureSettings'
import { ReportTypeMultiselect } from '@/reports/ReportTypeMultiselect'
import { canTargetAllOwned } from '@/reports/allOwnedScope'
import {
  getNoActionReasonsForRule,
  getOtherReportsClosure,
  getTakedownReportAction,
} from '@/reports/report-closure/reportClosureDefaults'
import { CollectionId, useCreateSubjectFromId } from '@/reports/helpers/subject'
import {
  canCloseOwnedContentReport,
  linksReportToEvent,
  submitAccountReportAction,
} from '@/reports/accountReportAction'
import {
  useReportArrowKeyNavigation,
  useReportAutoAdvance,
  useReports,
} from '@/reports/useReports'
import { HighProfileWarning } from '@/repositories/HighProfileWarning'
import { useLabelerAgent } from '@/shell/ConfigurationContext'
import { LastReviewedTimestamp } from '@/subject/LastReviewedTimestamp'
import { PriorityScore } from '@/subject/PriorityScore'
import { RecordAuthorStatus } from '@/subject/RecordAuthorStatus'
import {
  ReviewStateIcon,
  SubjectReviewStateBadge,
} from '@/subject/ReviewStateMarker'
import { useRefetchOnlineModerators } from '@/team/useOnlineModerators'
import {
  ComAtprotoRepoStrongRef,
  ToolsOzoneModerationDefs,
  ToolsOzoneModerationEmitEvent,
  ToolsOzoneReportDefs,
} from '@atproto/api'
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@heroicons/react/24/outline'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BlobListFormField } from 'app/actions/ModActionPanel/BlobList'
import { PolicySeveritySelector } from 'app/actions/ModActionPanel/PolicySeveritySelector'
import { ModActionPanelQuick } from 'app/actions/ModActionPanel/QuickAction'
import {
  useQuickAction,
  type QuickActionProps,
} from 'app/actions/ModActionPanel/useQuickAction'
import { EmailComposerFields } from 'components/email/Composer'
import { MemberView } from 'components/reports/MemberView'
import { MutedBadge } from 'components/reports/MutedBadge'
import { QueueBadge } from 'components/reports/QueueBadge'
import { PriorityBadge } from 'components/setting/report-priority/PriorityBadge'
import { ClosureResult } from '@/reports/ClosureResult'
import { ReasonBadge } from 'components/reports/ReasonBadge'
import {
  ActivityTimeline,
  ReportActionsBar,
  ReportActionType,
} from 'components/reports/ReportActions'
import { ReportStatusBadge } from 'components/reports/ReportStatusBadge'
import {
  AssignmentViewWithModerator,
  ViewersIndicator,
} from 'components/reports/ViewersIndicator'
import {
  useAssignModerator,
  useCloseReports,
  useCreateActivity,
  useUnassignModerator,
} from 'components/reports/hooks'
import { useAssignmentPolling } from 'components/reports/useAssignmentPolling'
import { ModToolContextPanel } from 'components/reports/ModToolContextPanel'
import { ReportBatchLink } from 'components/reports/ReportBatchLink'
import { useReportCreationEvent } from 'components/reports/useReportCreationEvent'
import { useReport } from '@/reports/useReport'
import { isReportUnavailable } from '@/queues/access'
import { LoadingFailed } from '@/common/Loader'
import {
  getVideoTimestampSeconds,
  ReportedVideoTimestamp,
} from 'components/reports/ReportedVideoTimestamp'
import { VideoTimestampProvider } from '@/common/video/TimestampContext'
import {
  getDefaultReportTypes,
  getHandleFromSubjectView,
  isAppealReportType,
} from 'components/reports/utils'
import { SubjectTagList } from 'components/tags/SubjectTagList'
import { WorkspacePanel } from 'components/workspace/Panel'
import { formatDistanceToNow } from 'date-fns'
import {
  useParams,
  usePathname,
  useRouter,
  useSearchParams,
} from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'react-toastify'
import Link from 'next/link'

const FORM_ID = 'report-detail-action-panel'

const REPORT_STATUS_EVENT_TYPES = new Set([
  MOD_EVENTS.ACKNOWLEDGE,
  MOD_EVENTS.TAKEDOWN,
  MOD_EVENTS.LABEL,
  MOD_EVENTS.COMMENT,
  MOD_EVENTS.ESCALATE,
  MOD_EVENTS.REVERSE_TAKEDOWN,
  MOD_EVENTS.RESOLVE_APPEAL,
])

function ReportInfoPanel({
  report,
  assignment,
  onClickDid,
}: {
  report: ToolsOzoneReportDefs.ReportView
  assignment?: ToolsOzoneReportDefs.ReportAssignment
  onClickDid?: (did: string) => void
}) {
  const labelerAgent = useLabelerAgent()
  const refetchOnlineModerators = useRefetchOnlineModerators()
  const [unassignConfirmOpen, setUnassignConfirmOpen] = useState(false)

  const {
    mutate: assignToMe,
    isPending,
    error,
  } = useAssignModerator({
    onSuccess: () => {
      toast.success('Report assigned to you')
      refetchOnlineModerators()
    },
  })

  const {
    mutate: unassignFromMe,
    isPending: isUnassigning,
    error: unassignError,
  } = useUnassignModerator({
    onSuccess: () => {
      toast.success('You have been unassigned from this report')
      setUnassignConfirmOpen(false)
    },
  })

  const reporterHandle = getHandleFromSubjectView(report.reporter)
  const createdAt = new Date(report.createdAt)

  // The report-creating event carries modTool context for reports filed by
  // external intake tools (e.g. fieldkit). The panel renders nothing unless the
  // tool is in the registry, so this is a no-op for ordinary reports.
  const { data: creationEvent } = useReportCreationEvent(report.eventId)

  const moderator = assignment?.moderator
  const isAssignedToMe = !!assignment && assignment.did === labelerAgent.did

  return (
    <div className="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-slate-900 p-4">
      {/* Report metadata */}
      <div className="flex flex-row flex-wrap items-center gap-2 mb-3">
        <ReasonBadge reasonType={report.reportType} />
        <ReportStatusBadge status={report.status} />
        <PriorityBadge report={report} />
        <MutedBadge isMuted={report.isMuted} />
        <AutomatedBadge report={report} />
        <QueueBadge reportId={report.id} queue={report.queue} />
        <span
          className="text-xs text-gray-500 dark:text-gray-400"
          title={createdAt.toLocaleString()}
        >
          {formatDistanceToNow(createdAt, { addSuffix: true })}
        </span>
      </div>

      <ClosureResult report={report} />

      {/* Reporter */}
      <div className="flex flex-row items-center gap-2">
        <span className="text-xs font-medium text-gray-500 dark:text-gray-400 shrink-0">
          Reporter:
        </span>
        {report.reporter.status && (
          <ReviewStateIcon
            subjectStatus={report.reporter.status}
            className="h-4 w-4 shrink-0"
          />
        )}
        {onClickDid ? (
          <button
            type="button"
            className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate hover:underline hover:text-blue-600 dark:hover:text-blue-400"
            onClick={() => onClickDid(report.reporter.subject)}
          >
            {reporterHandle ? `@${reporterHandle}` : report.reporter.subject}
          </button>
        ) : (
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200 truncate">
            {reporterHandle ? `@${reporterHandle}` : report.reporter.subject}
          </span>
        )}
      </div>

      {/* Comment */}
      {!!report.comment && (
        <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
          <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
            Comment
          </p>
          <TextWithLinks
            text={report.comment}
            className="text-sm text-gray-700 dark:text-gray-200 [overflow-wrap:anywhere]"
          />
        </div>
      )}

      <ReportedVideoTimestamp
        seconds={getVideoTimestampSeconds(creationEvent?.modTool)}
      />

      {/* Batch actions link, shown for any report whose creating event carries
          a modTool batchId (not just registered intake tools). */}
      <ReportBatchLink modTool={creationEvent?.modTool} />

      {/* External intake tool context (e.g. fieldkit) */}
      <ModToolContextPanel modTool={creationEvent?.modTool} />

      {/* Assignment */}
      <div className="mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
        {assignment ? (
          <div className="flex flex-row items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              {moderator ? (
                <MemberView
                  member={moderator}
                  assignedAt={assignment.assignedAt}
                  onClickDid={onClickDid}
                />
              ) : (
                <div className="text-sm text-gray-500 dark:text-gray-400">
                  Assigned to{' '}
                  {onClickDid ? (
                    <button
                      type="button"
                      className="hover:underline hover:text-blue-600 dark:hover:text-blue-400"
                      onClick={() => onClickDid(assignment.did)}
                    >
                      {assignment.did}
                    </button>
                  ) : (
                    assignment.did
                  )}
                </div>
              )}
            </div>
            {isAssignedToMe && (
              <ActionButton
                size="sm"
                appearance="outlined"
                onClick={() => setUnassignConfirmOpen(true)}
              >
                Unassign
              </ActionButton>
            )}
          </div>
        ) : (
          <div className="flex flex-row items-center gap-3">
            <ActionButton
              size="sm"
              appearance="outlined"
              disabled={isPending}
              onClick={() => assignToMe(report.id)}
            >
              {isPending ? 'Assigning…' : 'Assign to me'}
            </ActionButton>
            {!!error && (
              <span className="text-xs text-red-500 dark:text-red-400">
                {(error as any)?.message ?? 'Failed to assign'}
              </span>
            )}
          </div>
        )}
      </div>

      <ConfirmationModal
        isOpen={unassignConfirmOpen}
        setIsOpen={setUnassignConfirmOpen}
        title="Unassign yourself?"
        description={
          <>
            Are you sure you want to unassign yourself from this report? You
            will no longer be the moderator handling it.
          </>
        }
        confirmButtonText={isUnassigning ? 'Unassigning…' : 'Unassign'}
        confirmButtonDisabled={isUnassigning}
        error={
          unassignError
            ? ((unassignError as any)?.message ?? 'Failed to unassign')
            : undefined
        }
        onConfirm={() => unassignFromMe(report.id)}
      />
    </div>
  )
}

export function ReportDetailPageContent() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const reportId = Number(params.id)
  const labelerAgent = useLabelerAgent()
  const queryClient = useQueryClient()
  const emitEvent = useEmitEvent()
  const { toggleWorkspacePanel, isWorkspaceOpen } = useWorkspaceOpener()
  const refetchOnlineModerators = useRefetchOnlineModerators()

  const quickOpenParam = searchParams.get('quickOpen') ?? ''
  const setQuickActionPanelSubject = (subject: string) => {
    const nextParams = new URLSearchParams(searchParams)
    if (!subject) {
      nextParams.delete('quickOpen')
    } else {
      nextParams.set('quickOpen', subject)
    }
    router.push((pathname ?? '') + '?' + nextParams.toString())
  }

  const { prevReportId, nextReportId } = useReports(reportId)

  const { report, isFetching, isFetchedAfterMount, error, refetch } =
    useReport(reportId)

  // Register this session as a viewer only after the report read succeeds.
  const activityReview = searchParams.get('activityReview') === 'true'
  useEffect(() => {
    if (!report || activityReview) return
    labelerAgent.tools.ozone.report
      .assignModerator({ reportId })
      .then(() => refetchOnlineModerators())
      .catch(() => {})
  }, [reportId, !!report, activityReview]) // eslint-disable-line react-hooks/exhaustive-deps

  const [subjectOverride, setSubjectOverride] = useState<{
    reportId: number
    subject: string
  }>()
  const subject =
    subjectOverride?.reportId === reportId
      ? subjectOverride.subject
      : (report?.subject.subject ?? '')
  const setSubject = (subject: string) =>
    setSubjectOverride({ reportId, subject })

  const { viewers } = useAssignmentPolling({
    reportId,
    hasReport: !!report,
    initialAssigneeDid: report?.assignment?.did,
  })

  const createActivity = useCreateActivity()

  if (
    !report &&
    (isFetching || (!isFetchedAfterMount && !error)) &&
    Number.isSafeInteger(reportId) &&
    reportId > 0
  ) {
    return (
      <div className="flex flex-col items-center justify-center h-64">
        <Loading />
        <p className="text-gray-400 dark:text-gray-100 mt-2">
          Loading report...
        </p>
      </div>
    )
  }

  if (!report) {
    return (
      <div className="px-4 sm:px-6 lg:px-8 pt-6">
        {isReportUnavailable(error) ||
        !Number.isSafeInteger(reportId) ||
        reportId <= 0 ? (
          <div role="status">
            <h1 className="text-lg font-medium">Report unavailable</h1>
            <p className="mt-2 text-gray-500 dark:text-gray-400">
              This report does not exist or you no longer have access to it.
            </p>
            <Link href="/reports/beta" className="mt-3 inline-block underline">
              Back to reports
            </Link>
          </div>
        ) : (
          <div>
            <LoadingFailed error={error} />
            <ActionButton appearance="outlined" onClick={() => refetch()}>
              Retry
            </ActionButton>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="px-4 sm:px-6 lg:px-8 pt-4">
      <div className="mb-4 flex items-center gap-3">
        <ActionButton
          size="xs"
          appearance="primary"
          onClick={() => {
            const savedUrl = sessionStorage.getItem('ozone:reportsListUrl')
            router.push(savedUrl ?? '/reports/beta')
          }}
        >
          <ArrowLeftIcon className="h-4 w-4 mr-1" />
          Reports
        </ActionButton>
        <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          Report #{reportId}
        </h1>
        {(prevReportId !== null || nextReportId !== null) && (
          <div className="ml-auto flex items-center gap-1">
            <ActionButton
              size="xs"
              appearance="primary"
              disabled={prevReportId === null}
              className="disabled:opacity-50"
              onClick={() =>
                prevReportId !== null &&
                router.push(
                  `/reports/${prevReportId}${activityReview ? '?activityReview=true' : ''}`,
                )
              }
            >
              <ChevronLeftIcon className="h-4 w-4" />
              Prev
            </ActionButton>
            <ActionButton
              size="xs"
              appearance="primary"
              disabled={nextReportId === null}
              className="disabled:opacity-50"
              onClick={() =>
                nextReportId !== null &&
                router.push(
                  `/reports/${nextReportId}${activityReview ? '?activityReview=true' : ''}`,
                )
              }
            >
              Next
              <ChevronRightIcon className="h-4 w-4" />
            </ActionButton>
          </div>
        )}
      </div>

      {subject && report && (
        <ReportDetailLayout
          key={report.id}
          report={report}
          subject={subject}
          setSubject={setSubject}
          assignment={report.assignment}
          viewers={viewers}
          onSubmit={async (vals: ToolsOzoneModerationEmitEvent.InputSchema) => {
            const result = await emitEvent(
              hydrateModToolInfo(vals, ActionPanelNames.ReportPage),
            )
            const eventId = (result as { id?: number } | undefined)?.id
            if (!eventId) {
              throw new Error(
                'Moderation action did not return an event ID. Check the subject and report before retrying.',
              )
            }
            if (vals.event.$type === MOD_EVENTS.RESOLVE_APPEAL) {
              try {
                await emitEvent(
                  hydrateModToolInfo(
                    {
                      subject: vals.subject,
                      createdBy: vals.createdBy,
                      event: { $type: MOD_EVENTS.ACKNOWLEDGE },
                    },
                    ActionPanelNames.ReportPage,
                  ),
                )
              } finally {
                queryClient.invalidateQueries({ queryKey: ['modSubjectStatus'] })
              }
            }
            const isCascaded =
              vals.event.$type !== MOD_EVENTS.EMAIL &&
              report.subject.type !== 'account' &&
              vals.subject.$type === 'com.atproto.admin.defs#repoRef'
            if (
              isCascaded &&
              eventId &&
              !linksReportToEvent(report.id, vals.reportAction)
            ) {
              await createActivity.mutateAsync({
                reportId: report.id,
                activity: {
                  $type: 'tools.ozone.report.defs#noteActivity',
                },
                internalNote: `Account-level actions were taken as a result of actioning this report. (${window.location.origin}/events/${eventId})`,
                isAutomated: true,
              })
            }
            queryClient.invalidateQueries({
              queryKey: vals.reportAction ? ['report'] : ['report', reportId],
            })
            queryClient.invalidateQueries({
              queryKey: vals.reportAction
                ? ['reportActivities']
                : ['reportActivities', reportId],
            })
            if (vals.reportAction) {
              queryClient.invalidateQueries({ queryKey: ['betaReports'] })
              queryClient.invalidateQueries({ queryKey: ['events'] })
            }
            return eventId
          }}
          onCancel={() => router.push('/reports')}
          onClickDid={setQuickActionPanelSubject}
        />
      )}
      <ModActionPanelQuick
        open={!!quickOpenParam}
        onClose={() => setQuickActionPanelSubject('')}
        setSubject={setQuickActionPanelSubject}
        subject={quickOpenParam}
        subjectOptions={subject ? [subject] : [quickOpenParam]}
        isInitialLoading={isFetching && !report}
        onSubmit={async (vals: ToolsOzoneModerationEmitEvent.InputSchema) => {
          await emitEvent(
            hydrateModToolInfo(vals, ActionPanelNames.QuickAction),
          )
          queryClient.invalidateQueries({ queryKey: ['report', reportId] })
          queryClient.invalidateQueries({
            queryKey: ['reportActivities', reportId],
          })
        }}
      />
      <WorkspacePanel
        open={isWorkspaceOpen}
        onClose={() => toggleWorkspacePanel()}
      />
    </div>
  )
}

export function ReportDetailLayout(props: {
  report: ToolsOzoneReportDefs.ReportView
  subject: string
  setSubject: (subject: string) => void
  onSubmit: (
    vals: ToolsOzoneModerationEmitEvent.InputSchema,
  ) => Promise<number | void>
  onCancel: () => void
  assignment?: ToolsOzoneReportDefs.ReportAssignment
  viewers: AssignmentViewWithModerator[]
  onClickDid?: (did: string) => void
}) {
  const {
    report,
    subject,
    setSubject,
    onSubmit,
    onCancel,
    assignment,
    viewers,
    onClickDid,
  } = props
  const isAppeal = isAppealReportType(report.reportType)
  const subjectOptions = [subject]

  const router = useRouter()
  const labelerAgent = useLabelerAgent()
  const createSubjectFromId = useCreateSubjectFromId()
  const closeReport = useCreateActivity()
  const closeReports = useCloseReports()
  const reportClosureSettings = useReportClosureSettings()
  useReportArrowKeyNavigation(report.id)
  useReportAutoAdvance(report.id, report.status)

  const [defaultReportActionScope, setDefaultReportActionScope] = useState<
    'current' | 'all' | 'types'
  >('current')
  const [chosenReportActionScope, setChosenReportActionScope] = useState<
    'none' | 'current' | 'all' | 'types' | 'allOwned' | null
  >(null)
  const [permanentReportActionScope, setPermanentReportActionScope] = useState<
    'none' | 'current' | 'types'
  >('types')
  const [reportActionTypes, setReportActionTypes] = useState<string[]>(() =>
    report.subject.type === 'message' && report.reportType
      ? [report.reportType]
      : getDefaultReportTypes(report),
  )
  const [configuredReportActionTypes, setConfiguredReportActionTypes] =
    useState<{ key: string; types: string[] }>()
  const [otherReportsOverride, setOtherReportsOverride] = useState<{
    key: string
    checked: boolean
  }>()
  const [selectedAction, setSelectedAction] = useState<ReportActionType>(null)
  const appealLabelActionStarted = useRef(false)
  const accountReportActionStarted = useRef(false)
  const [requestedApplyToAccount, setApplyToAccount] = useState(false)
  const isSubjectRecord = subject.startsWith('at://')

  const resolveAppealForReport = async (createdBy: string, comment?: string) => {
    const { data: creationEvent } =
      await labelerAgent.tools.ozone.moderation.getEvent({ id: report.eventId })
    const subjectView = creationEvent.subject
    let appealSubject: ToolsOzoneModerationEmitEvent.InputSchema['subject']
    if (
      report.subject.type === 'account' &&
      (ToolsOzoneModerationDefs.isRepoView(subjectView) ||
        ToolsOzoneModerationDefs.isRepoViewNotFound(subjectView))
    ) {
      appealSubject = {
        $type: 'com.atproto.admin.defs#repoRef',
        did: subjectView.did,
      }
    } else if (ToolsOzoneModerationDefs.isRecordView(subjectView)) {
      appealSubject = {
        $type: 'com.atproto.repo.strongRef',
        uri: subjectView.uri,
        cid: subjectView.cid,
      }
    } else if (ToolsOzoneModerationDefs.isConvoView(subjectView)) {
      appealSubject = {
        $type: 'chat.bsky.convo.defs#convoRef',
        did: subjectView.did,
        convoId: subjectView.convoId,
      } as ToolsOzoneModerationEmitEvent.InputSchema['subject']
    } else if (
      parseAtUri(report.subject.subject)?.collection === CollectionId.Message
    ) {
      const result = await createSubjectFromId(report.subject.subject, {
        subject: report.subject.subject,
        eventId: report.eventId,
        reportedBy: report.reportedBy,
      })
      appealSubject = result.subject
    } else {
      const reportUri = report.subject.subject
      const reportStatusSubject = report.subject.status?.subject

      // getReport may omit subject status when the record can no longer be
      // hydrated. queryStatuses still returns the stored strong reference for
      // deleted records, which is needed to resolve an appeal on that record.
      if (
        ComAtprotoRepoStrongRef.isMain(reportStatusSubject) &&
        reportStatusSubject.uri === reportUri
      ) {
        appealSubject = reportStatusSubject
      } else if (
        report.subject.record?.uri === reportUri &&
        report.subject.record.cid
      ) {
        appealSubject = {
          $type: 'com.atproto.repo.strongRef',
          uri: reportUri,
          cid: report.subject.record.cid,
        }
      } else {
        const { data } =
          await labelerAgent.api.tools.ozone.moderation.queryStatuses({
            subject: reportUri,
            includeMuted: true,
            limit: 1,
          })
        const statusSubject = data.subjectStatuses[0]?.subject
        if (
          ComAtprotoRepoStrongRef.isMain(statusSubject) &&
          statusSubject.uri === reportUri
        ) {
          appealSubject = statusSubject
        } else {
          throw new Error('Cannot determine the appeal subject for this report')
        }
      }
    }
    await onSubmit({
      subject: appealSubject,
      createdBy,
      event: {
        $type: MOD_EVENTS.RESOLVE_APPEAL,
        comment: comment?.trim() ? comment : '[RESOLVING_APPEAL]',
      },
    })
  }

  const closeCurrentReport = async () => {
    await closeReport.mutateAsync({
      reportId: report.id,
      activity: { $type: 'tools.ozone.report.defs#closeActivity' },
    })
  }

  const wrappedOnSubmit = async (
    vals: ToolsOzoneModerationEmitEvent.InputSchema,
    options?: Parameters<QuickActionProps['onSubmit']>[1],
  ) => {
    let finalVals = vals

    // When "Apply action to account" is checked, override the subject to be account-level
    if (applyToAccount && isSubjectRecord) {
      const did = getDidFromUri(subject)
      if (did) {
        finalVals = {
          ...vals,
          subject: {
            $type: 'com.atproto.admin.defs#repoRef',
            did,
          },
        }
      }
    }

    const subj = (finalVals as any).subject
    const event = finalVals.event
    const eventType = event?.$type as string | undefined
    if (options?.supplementalLabelEvent && eventType === MOD_EVENTS.LABEL) {
      // Finish removals on older CIDs before the final event closes the report.
      await onSubmit(finalVals)
      return
    }
    const actionComment =
      event && 'comment' in event && typeof event.comment === 'string'
        ? event.comment
        : undefined
    const isAppealLabel = isAppeal && eventType === MOD_EVENTS.LABEL
    const isFirstAppealLabel = isAppealLabel && !appealLabelActionStarted.current
    if (isAppealLabel) {
      if (appealLabelActionStarted.current) {
        // A label removal can emit one event per record CID. Only the first
        // event should close the report and resolve the appeal.
        await onSubmit(finalVals)
        return
      }
      appealLabelActionStarted.current = true
    }
    // check if event was cascaded to the owning account
    const isCascaded =
      report.subject.type !== 'account' &&
      subj.$type === 'com.atproto.admin.defs#repoRef'

    const closeOtherReports = async () => {
      if (
        !noActionOtherReports ||
        !otherReportsClosure ||
        eventType !== modEventType ||
        validSubjectString(finalVals.subject) !== otherReportsClosure.subject
      ) {
        return
      }
      try {
        await closeReports.mutateAsync(otherReportsClosure)
      } catch (error) {
        toast.error(
          `The moderation action was applied. Closing other reports failed. ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }

    try {
      if (eventType && REPORT_STATUS_EVENT_TYPES.has(eventType as any)) {
        if (
          eventType === MOD_EVENTS.TAKEDOWN &&
          (reportActionScope === 'types' || reportActionScope === 'none') &&
          usePermanentActionedDefault
        ) {
          if (subj.$type === 'com.atproto.admin.defs#repoRef') {
            // The account event can link an explicit record ID outside its
            // bulk subject scope. The API protects other active reviews.
            const currentReportId =
              report.status !== 'closed' &&
              (report.subject.type === 'account' ||
                report.subject.type === 'record' ||
                actionedSubjectTypes.some((type) => type === report.subject.type)) &&
              getDidFromUri(report.subject.subject) === subj.did
                ? report.id
                : undefined
            const reportAction =
              reportActionScope === 'types'
                ? getTakedownReportAction(
                    reportClosureSettings.eligibleActionedReasons,
                    selectedReportTypes,
                    true,
                    currentReportId,
                    actionedSubjectTypes,
                  )
                : undefined
            await onSubmit({ ...finalVals, reportAction })
            await closeOtherReports()
            setSelectedAction(null)
          } else {
            // Link reports to the account takedown when the content action cascades.
            await onSubmit(finalVals)
          }
          return
        }
        if (
          applyToAccount &&
          isCascaded &&
          canCloseOwnedContentReport(report.subject.type, eventType)
        ) {
          const messageSubject =
            report.subject.type === 'message' &&
            reportActionScope === 'types' &&
            selectedReportTypes.length > 0 &&
            report.status !== 'closed'
              ? (
                  await createSubjectFromId(report.subject.subject, {
                    subject: report.subject.subject,
                    eventId: report.eventId,
                    reportedBy: report.reportedBy,
                  })
                ).subject
              : undefined
          await submitAccountReportAction({
            report,
            input: finalVals,
            scope: reportActionScope,
            reportTypes: selectedReportTypes,
            messageSubject,
            reportActionStarted: accountReportActionStarted,
            onSubmit,
            onLinked: isAppeal
              ? () => resolveAppealForReport(finalVals.createdBy, actionComment)
              : undefined,
          })
          await closeOtherReports()
          setSelectedAction(null)
          return
        }
        if (
          reportActionScope === 'allOwned' &&
          permanentAccountTakedownFromContent &&
          !isCascaded &&
          eventType === MOD_EVENTS.TAKEDOWN
        ) {
          // Let the account takedown link reports across the owner’s subjects.
          await onSubmit(finalVals)
          return
        }
        if (
          reportActionScope === 'allOwned' &&
          !canTargetAllOwned(
            subj.$type === 'com.atproto.admin.defs#repoRef',
            eventType,
          )
        ) {
          throw new Error(
            'Account-wide report closure requires an account label change, takedown, or takedown reversal',
          )
        }
        if (isCascaded && reportActionScope !== 'allOwned') {
          // Send original event without a report action
          await onSubmit(finalVals)
          // Automatic account follow-ups leave appeal resolution to the primary action.
          if (
            isAppeal &&
            applyToAccount &&
            eventType !== MOD_EVENTS.RESOLVE_APPEAL
          ) {
            await resolveAppealForReport(finalVals.createdBy, actionComment)
            await closeCurrentReport()
          }
        } else {
          const reportAction: ToolsOzoneModerationEmitEvent.ReportAction & {
            allOwned?: boolean
          } = {}
          if (
            reportActionScope === 'current' ||
            (eventType !== MOD_EVENTS.ESCALATE &&
              eventType !== MOD_EVENTS.RESOLVE_APPEAL)
          ) {
            reportAction.ids = [report.id]
          }
          if (isAppeal) {
            reportAction.types = [report.reportType]
          } else if (reportActionScope === 'all') {
            reportAction.all = true
          } else if (reportActionScope === 'allOwned') {
            reportAction.allOwned = true
          } else if (
            reportActionScope === 'types' &&
            selectedReportTypes.length > 0
          ) {
            reportAction.types = selectedReportTypes
          }
          await onSubmit({
            ...finalVals,
            reportAction: Object.keys(reportAction).length
              ? reportAction
              : undefined,
          })

          if (
            isAppeal &&
            eventType !== MOD_EVENTS.RESOLVE_APPEAL
          ) {
            await resolveAppealForReport(finalVals.createdBy, actionComment)
            if (
              eventType !== MOD_EVENTS.LABEL &&
              eventType !== MOD_EVENTS.REVERSE_TAKEDOWN &&
              reportActionScope !== 'allOwned'
            ) {
              await closeCurrentReport()
            }
          }
        }

        await closeOtherReports()
        setSelectedAction(null) // Reset after successful submission
      } else {
        await onSubmit(finalVals)
      }
    } catch (err) {
      if (isFirstAppealLabel) {
        appealLabelActionStarted.current = false
      }
      throw err
    }
  }

  const handleCancelAction = () => {
    setSelectedAction(null)
  }

  const {
    submission,
    onFormSubmit,
    record,
    isSubjectDid,
    isAccountAction,
    isMessageSubject,
    applyToAccount,
    messageAccountAction,
    profile,
    subjectStatus,
    owningAccountHasNoAction,
    selectedSeverityLevelName,
    canManageChat,
    currentLabels,
    allLabels,
    messageLabelsUnavailable,
    isFetchingSubject,
    repo,
    modEventType,
    shouldShowDurationInHoursField,
    isLabelEvent,
    areLabelsLoading,
    areAccountActionsLoading,
    isTakedownEvent,
    isReverseTakedownEvent,
    setModEventType,
    policyDetails,
    strikeData,
    strikeDataError,
    currentStrikes,
    actionRecommendation,
    willPermanentlyTakedownAccount,
    isPermanentAccountTakedown,
    actionTargets,
    severityLevelStrikeCount,
    selectedPolicyName,
    durationSelectorRef,
    takedownDurationProps,
    submitButton,
    handlePolicySelect,
    handleSeverityLevelSelect,
    handleManualSeverityLevelSelect,
    targetServices,
    setTargetServices,
    config,
    showAutomatedEmailComposer,
    showCantEmailError,
    automatedEmailTemplate,
    communicationTemplates,
    theme,
    recipientLanguages,
    emailContent,
    setEmailContent,
    onEmailTemplateSelect,
    emailSubjectField,
    showRecordAgeWarning,
    recordAgeWarningText,
    preferredSeverityLevelName,
  } = useQuickAction({
    onCancel,
    onSubmit: wrappedOnSubmit,
    subject,
    setSubject,
    subjectOptions,
    applyToAccount: requestedApplyToAccount,
    report: {
      subject: report.subject.subject,
      eventId: report.eventId,
      reportedBy: report.reportedBy,
    },
  })

  // Sync the selected action with its event type and report closing scope.
  useEffect(() => {
    appealLabelActionStarted.current = false
    if (selectedAction) accountReportActionStarted.current = false
    setChosenReportActionScope(null)
    setPermanentReportActionScope('types')
    setConfiguredReportActionTypes(undefined)
    setOtherReportsOverride(undefined)
    if (selectedAction === 'label') {
      setModEventType(MOD_EVENTS.LABEL)
      setDefaultReportActionScope('types')
    } else if (selectedAction === 'takedown') {
      setModEventType(MOD_EVENTS.TAKEDOWN)
      setDefaultReportActionScope('types')
    } else if (selectedAction === 'revert-takedown') {
      setModEventType(MOD_EVENTS.REVERSE_TAKEDOWN)
      setDefaultReportActionScope('current')
    } else if (report.subject.type === 'message') {
      setModEventType(MOD_EVENTS.ACKNOWLEDGE)
    }
  }, [
    selectedAction,
    subject,
    report.reportType,
    report.subject.type,
    setModEventType,
  ])

  const closurePolicy = isLabelEvent ? undefined : selectedPolicyName
  const closureDefault = isAppeal
    ? undefined
    : findReportClosureDefault(
        reportClosureSettings.data,
        modEventType,
        actionTargets,
        report.reportType,
        closurePolicy,
      )
  const actionedDefault = closureDefault?.actioned
  const noActionDefault = closureDefault?.['no-actioned']
  const matchesPermanentAccountRule =
    isPermanentAccountTakedown &&
    closureDefault?.when.subject.$type === ACCOUNT_SUBJECT
  const usePermanentActionedDefault =
    matchesPermanentAccountRule && !!actionedDefault
  const useSubjectTakedownClosureDefault =
    modEventType === MOD_EVENTS.TAKEDOWN &&
    !!closureDefault?.actioned &&
    closureDefault.when.subject.$type !== ACCOUNT_SUBJECT
  const useConfiguredReportTypes =
    usePermanentActionedDefault || useSubjectTakedownClosureDefault
  const showReportAction = (REPORT_STATUS_EVENT_TYPES as Set<string>).has(
    modEventType,
  )
  const showAccountReportClosure =
    applyToAccount &&
    isSubjectRecord &&
    report.status !== 'closed' &&
    canCloseOwnedContentReport(report.subject.type, modEventType)
  const permanentAccountTakedownFromContent =
    selectedAction === 'takedown' &&
    (report.subject.type === 'record' || report.subject.type === 'message') &&
    isSubjectRecord &&
    !applyToAccount &&
    willPermanentlyTakedownAccount
  const showAllOwned = canTargetAllOwned(
    isSubjectDid || applyToAccount || permanentAccountTakedownFromContent,
    modEventType,
  )
  const showConversationAllOwned =
    applyToAccount &&
    report.subject.type === 'conversation' &&
    report.status !== 'closed' &&
    showAllOwned
  const showAllOwnedOption =
    showConversationAllOwned || (!usePermanentActionedDefault && showAllOwned)
  const showReportClosureScope =
    showReportAction &&
    !isAppeal &&
    (usePermanentActionedDefault ||
      !applyToAccount ||
      showAccountReportClosure ||
      showConversationAllOwned ||
      !!messageAccountAction)
  const showStandardClosureOptions =
    !showConversationAllOwned || usePermanentActionedDefault

  const initialReportActionScope = useSubjectTakedownClosureDefault
    ? 'types'
    : defaultReportActionScope
  const standardReportActionScope = messageAccountAction
    ? chosenReportActionScope === 'allOwned' && showAllOwned
      ? 'allOwned'
      : chosenReportActionScope === 'types' && showAccountReportClosure
        ? 'types'
        : 'current'
    : applyToAccount
      ? chosenReportActionScope === 'all' ||
        (chosenReportActionScope === 'allOwned' && !showAllOwned)
        ? 'types'
        : (chosenReportActionScope ?? 'types')
      : chosenReportActionScope === 'none' ||
          (chosenReportActionScope === 'allOwned' && !showAllOwned)
        ? initialReportActionScope
        : (chosenReportActionScope ?? initialReportActionScope)
  const reportActionScope = isAppeal
    ? 'current'
    : showConversationAllOwned && chosenReportActionScope === 'allOwned'
      ? 'allOwned'
      : usePermanentActionedDefault
        ? permanentReportActionScope
        : showConversationAllOwned
          ? 'none'
          : standardReportActionScope

  const actionedSubjectTypes = actionedDefault?.subjectTypes ?? []
  const noActionReasons = getNoActionReasonsForRule(
    reportClosureSettings.eligibleNoActionReasons,
    reportClosureSettings.excludedReasons,
    noActionDefault,
  )
  const showNoActionCheckbox = !!noActionDefault
  const closeAcrossAccount =
    matchesPermanentAccountRule && !!noActionDefault?.includeAllOwned
  const noActionTarget =
    matchesPermanentAccountRule || isAccountAction
      ? getDidFromUri(subject)
      : subject
  const currentMessageReport =
    report.subject.type === 'message' && noActionTarget === report.subject.subject
      ? report
      : undefined
  const closureOverrideKey = JSON.stringify([
    subject,
    modEventType,
    noActionTarget,
    closeAcrossAccount,
    closurePolicy,
    closureDefault?.when,
  ])
  const selectedReportTypes = useConfiguredReportTypes
    ? configuredReportActionTypes?.key === closureOverrideKey
      ? configuredReportActionTypes.types
      : (actionedDefault?.types ?? [report.reportType])
    : reportActionTypes
  const otherReportsClosure =
    showNoActionCheckbox &&
    (reportActionScope === 'current' || reportActionScope === 'types') &&
    noActionTarget &&
    (parseAtUri(noActionTarget)?.collection !== CollectionId.Message ||
      currentMessageReport)
      ? getOtherReportsClosure(
          noActionReasons.eligibleReasons,
          noActionTarget,
          closeAcrossAccount,
          reportActionScope === 'types'
            ? [...selectedReportTypes, report.reportType]
            : [report.reportType],
          currentMessageReport,
          noActionDefault,
        )
      : undefined
  const noActionOtherReports =
    otherReportsOverride?.key === closureOverrideKey
      ? otherReportsOverride.checked
      : !!noActionDefault

  const reportClosureHelp = {
    none: 'Applies the action and leaves all reports open.',
    current: messageAccountAction && !showAccountReportClosure
      ? 'Applies the account action and leaves this message report open.'
      : showNoActionCheckbox
        ? 'Links this report to the action.'
        : 'Closes this report and leaves other reports open.',
    all: 'Closes this report and all eligible reports on this subject.',
    types: usePermanentActionedDefault
      ? actionedSubjectTypes.every((type) => type === 'account')
        ? 'Links the current report when eligible, plus eligible reports of the selected types on the account.'
        : 'Links the current report when eligible, plus eligible reports of the selected types on the account and configured content subject types.'
      : applyToAccount
        ? 'Closes this report plus eligible reports of the selected types on this subject and its account.'
        : 'Closes this report plus eligible reports of the selected types on this subject.',
    allOwned:
      'Closes this report and eligible reports on the account and its subjects.',
  }[reportActionScope]

  useEffect(() => {
    if (!showAllOwnedOption) {
      setChosenReportActionScope((scope) =>
        scope === 'allOwned' ? null : scope,
      )
    }
  }, [showAllOwnedOption])

  const subjectDid =
    report.subject.repo?.did || profile?.did || repo?.did || record?.repo.did

  return (
    <VideoTimestampProvider>
      <div className="dark:text-gray-50">
        <div className="flex flex-col lg:flex-row gap-6">
        {/* Left col */}
        <div className="flex-1 min-w-0">
          {/* Subject preview */}
          <div className="max-w-xl mb-3">
            <PreviewCard
              subject={subject}
              isAuthorDeactivated={!!record?.repo.deactivatedAt}
              isAuthorTakendown={
                !!record?.repo.moderation.subjectStatus?.takendown
              }
              onOpenInActionPanel={onClickDid}
            >
              {!isSubjectDid && record?.repo && (
                <div className="-ml-1 my-2">
                  <RecordAuthorStatus repo={record.repo} profile={profile} />
                </div>
              )}
            </PreviewCard>
          </div>

          {/* Subject status */}
          {!!subjectStatus && (
            <div className="pb-4">
              <p className="flex flex-row items-center">
                {!!subjectStatus.priorityScore && (
                  <PriorityScore priorityScore={subjectStatus.priorityScore} />
                )}
                {!!subjectStatus.ageAssuranceState &&
                  subjectStatus.ageAssuranceState !== 'unknown' && (
                    <AgeAssuranceBadge
                      ageAssuranceState={subjectStatus.ageAssuranceState}
                      className="mr-1"
                    />
                  )}
                <SubjectReviewStateBadge subjectStatus={subjectStatus} />
                <LastReviewedTimestamp subjectStatus={subjectStatus} />
              </p>
              {!!subjectStatus.comment && (
                <div className="mt-2">
                  <Alert
                    type="info"
                    title="Note"
                    body={<TextWithLinks text={subjectStatus.comment} />}
                  />
                </div>
              )}
              {!!record?.repo.moderation.subjectStatus?.comment && (
                <div className="mt-2">
                  <Alert
                    type="info"
                    title="Account Note"
                    body={
                      <TextWithLinks
                        text={record.repo.moderation.subjectStatus.comment}
                      />
                    }
                  />
                </div>
              )}
            </div>
          )}

          {/* Blobs */}
          {!!record?.blobs?.length && (
            <BlobListFormField
              blobs={record.blobs}
              authorDid={record.repo.did}
              className="mb-2"
            />
          )}

          {/* DM meta */}
          {isSubjectDid && canManageChat && (
            <div className="mb-2">
              <MessageActorMeta did={subject} />
            </div>
          )}

          {/* Labels */}
          <div className="mb-2">
            <FormLabel
              label="Labels"
              className="flex flex-row items-center gap-2"
            >
              <LabelList className="-ml-1 -mt-1 flex-wrap">
                {messageLabelsUnavailable ? (
                  <span>
                    {isFetchingSubject
                      ? 'Loading labels...'
                      : 'Could not load message labels'}
                  </span>
                ) : !currentLabels.length && (
                  <LabelListEmpty className="ml-1" />
                )}
                {allLabels.map((label) => (
                  <ModerationLabel
                    key={label.val}
                    label={label}
                    recordAuthorDid={`${repo?.did || record?.repo.did}`}
                  />
                ))}
              </LabelList>
            </FormLabel>
          </div>

          {/* Subject tags */}
          {!!subjectStatus?.tags?.length && (
            <div className="mb-2">
              <FormLabel
                label="Tags"
                className="flex flex-row items-center gap-2"
              >
                <SubjectTagList
                  tags={subjectStatus.tags}
                  className="-mt-1 -ml-1 flex-wrap gap-1"
                />
              </FormLabel>
            </div>
          )}

          {/* Account labels (records only) */}
          {!isSubjectDid && !!profile?.labels?.length && (
            <div className="mb-2 flex flex-row items-center">
              <div className="mr-1">Account Labels</div>
              {profile.labels.map((label) => (
                <ModerationLabel
                  label={label}
                  key={label.val}
                  recordAuthorDid={profile.did}
                />
              ))}
            </div>
          )}

          {/* Account tags (records only) */}
          {!!record?.repo.moderation.subjectStatus?.tags?.length && (
            <div className="mb-2 flex flex-row items-center">
              <div className="mr-2">Account Tags</div>
              <SubjectTagList
                tags={record.repo.moderation.subjectStatus.tags}
                className="-ml-1 flex-wrap gap-1"
              />
            </div>
          )}

          {/* Open account in action panel */}
          {!isSubjectDid && subjectDid && (
            <div className="">
              <button
                type="button"
                onClick={() =>
                  router.replace(
                    `${window.location.origin}/reports/${report.id}?quickOpen=${subjectDid}`,
                  )
                }
                className="text-xs text-gray-500 underline"
              >
                Open account in action panel
              </button>
            </div>
          )}

          {/* Event stream */}
          <div className="mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
            <ModEventList
              subject={subject}
              stats={{
                accountStrike: subjectStatus?.accountStrike ?? strikeData,
              }}
            />
          </div>
        </div>

        {/* Right col */}
        <div className="w-full lg:w-1/2 shrink-0">
          <ReportInfoPanel
            report={report}
            assignment={assignment}
            onClickDid={onClickDid}
          />

          <ViewersIndicator viewers={viewers} onClickDid={onClickDid} />

          {owningAccountHasNoAction && <NoActionWarning />}
          {profile && (
            <div className="mb-3">
              <HighProfileWarning profile={profile} />
            </div>
          )}
          <ConversationSubjectWarning
            subject={subject}
            setSubject={setSubject}
            className="mb-3"
          />

          {/* Strike data error - unlikely to happen */}
          {!!strikeDataError && (isTakedownEvent || isReverseTakedownEvent) && (
            <div className="mb-3">
              <Alert
                type="error"
                title="Error loading strike data!"
                body={
                  <>
                    Please be cautious when taking actions that require
                    up-to-date strike info.{' '}
                    <button
                      className="underline"
                      onClick={() => window.location.reload()}
                    >
                      Click here
                    </button>{' '}
                    to reload strike data for this account.
                  </>
                }
              />
            </div>
          )}

          <ReportActionsBar
            report={report}
            currentUserDid={labelerAgent.did}
            selectedAction={selectedAction}
            onActionSelect={setSelectedAction}
            subjectStatus={subjectStatus}
            onResolveAppeal={
              isAppeal
                ? (comment) => resolveAppealForReport(config.did, comment)
                : undefined
            }
            onSendEmail={
              isAppeal
                ? async (emailEvent) => {
                    const did = report.subject.subject.startsWith('did:')
                      ? report.subject.subject
                      : getDidFromUri(report.subject.subject)
                    if (!did) {
                      throw new Error('Cannot determine the email recipient')
                    }
                    await onSubmit({
                      subject: {
                        $type: 'com.atproto.admin.defs#repoRef',
                        did,
                      },
                      createdBy: labelerAgent.assertDid,
                      event: emailEvent,
                      reportAction: { ids: [report.id] },
                    })
                  }
                : undefined
            }
          />

          <div className={selectedAction ? '' : 'hidden'}>
            <form id={FORM_ID} onSubmit={onFormSubmit}>
              <div className="relative flex flex-row gap-3 items-center mb-3">
                <span className="text-sm font-medium text-teal-700 dark:text-teal-300">
                  {selectedAction === 'label'
                    ? 'Label'
                    : selectedAction === 'takedown'
                      ? 'Takedown'
                      : selectedAction === 'revert-takedown'
                        ? 'Revert Takedown'
                        : 'Action'}
                </span>
                <ModEventDetailsPopover
                  modEventType={modEventType}
                  isMessage={isMessageSubject && !applyToAccount}
                />
              </div>

              {isSubjectRecord && (
                <>
                  {messageAccountAction && (
                    <div className="mb-3">
                      <Alert
                        type="warning"
                        showIcon
                        title="Account action"
                        body={messageAccountAction}
                      />
                    </div>
                  )}
                  <Checkbox
                    value="true"
                    id="applyToAccount"
                    name="applyToAccount"
                    className="mb-3 flex items-center"
                    checked={applyToAccount}
                    disabled={!!messageAccountAction}
                    onChange={(e) => {
                      setApplyToAccount(e.target.checked)
                      setChosenReportActionScope(null)
                      accountReportActionStarted.current = false
                    }}
                    label="Apply action to account"
                  />
                </>
              )}

              {(isTakedownEvent || isReverseTakedownEvent) && (
                <PolicySeveritySelector
                  defaultPolicy={selectedPolicyName}
                  policyDetails={policyDetails}
                  handlePolicySelect={handlePolicySelect}
                  handleSeverityLevelSelect={handleSeverityLevelSelect}
                  preferredDefaultSeverityLevel={
                    isTakedownEvent ? preferredSeverityLevelName : undefined
                  }
                  onSeverityLevelUserSelect={
                    isTakedownEvent ? handleManualSeverityLevelSelect : undefined
                  }
                  severityLevelStrikeCount={severityLevelStrikeCount}
                  defaultSeverityLevel={selectedSeverityLevelName}
                  currentStrikes={currentStrikes}
                  actionRecommendation={actionRecommendation}
                  variant={
                    isReverseTakedownEvent ? 'reverse-takedown' : 'takedown'
                  }
                  targetServices={targetServices}
                  setTargetServices={setTargetServices}
                  isAccountAction={isAccountAction}
                  recommendedPolicies={report.queue?.recommendedPolicies}
                />
              )}

              {shouldShowDurationInHoursField && (
                <div className="flex flex-row gap-2">
                  <FormLabel
                    label=""
                    htmlFor="durationInHours"
                    className="mb-1 mt-2"
                  >
                    <ActionDurationSelector
                      key={takedownDurationProps && 'takedown'}
                      ref={durationSelectorRef}
                      action={modEventType}
                      required={!isLabelEvent}
                      showPermanent
                      defaultValue={0}
                      labelText={isLabelEvent ? 'Label duration' : ''}
                      {...takedownDurationProps}
                    />
                  </FormLabel>
                </div>
              )}

              {isLabelEvent && (
                <div className="mt-2">
                  {areLabelsLoading && <p>Refreshing labels...</p>}
                  <LabelSelector
                    key={JSON.stringify([
                      subject,
                      applyToAccount,
                      currentLabels,
                      allLabels.map(({ src, val }) => [src, val]),
                    ])}
                    id="labels"
                    name="labels"
                    form={FORM_ID}
                    defaultLabels={currentLabels.filter((label) => {
                      const isEditableLabel = allLabels.some(
                        (l) => l.val === label && l.src === config.did,
                      )
                      return !isSelfLabel(label) && isEditableLabel
                    })}
                  />
                </div>
              )}

              <div className="mt-2">
                <Textarea
                  name="comment"
                  placeholder="Reason for action (optional)"
                  className="block w-full mb-3"
                />
              </div>

              {showAutomatedEmailComposer && (
                <EmailComposerFields
                  defaultTemplate={
                    actionRecommendation
                      ? automatedEmailTemplate?.name
                      : undefined
                  }
                  templateLabel={
                    recipientLanguages.languages.length > 1
                      ? `Template (account languages: ${recipientLanguages.languages.join(
                          ', ',
                        )})`
                      : 'Template'
                  }
                  onTemplateSelect={onEmailTemplateSelect}
                  communicationTemplates={communicationTemplates}
                  recipientLanguages={recipientLanguages}
                  subjectField={emailSubjectField}
                  content={emailContent || ''}
                  setContent={setEmailContent}
                  theme={theme}
                  isSending={submission.isSubmitting}
                  requiresConfirmation={false}
                  isConfirmed={true}
                  toggleConfirmation={() => null}
                />
              )}
              {showCantEmailError && (
                <div className="my-2">
                  <Alert
                    showIcon
                    type="warning"
                    title="Cannot send email to this user"
                    body="This user's account is hosted on PDS that does not allow sending emails. Please check the PDS of the user to verify."
                  />
                </div>
              )}

              {showReportAction && isAppeal && (
                <p className="my-3 text-xs text-gray-500 dark:text-gray-400">
                  Resolves and closes appeals on the subject.
                </p>
              )}
              {showReportClosureScope && (
                <div className="mt-2 mb-3 space-y-2">
                  <Select
                    className="w-full"
                    aria-label="Report closure"
                    aria-describedby="report-closure-help"
                    value={reportActionScope}
                    onChange={(e) => {
                      const scope = e.target.value as
                        | 'none'
                        | 'current'
                        | 'all'
                        | 'types'
                        | 'allOwned'
                      if (usePermanentActionedDefault && scope !== 'allOwned') {
                        if (
                          scope === 'none' ||
                          scope === 'current' ||
                          scope === 'types'
                        ) {
                          setPermanentReportActionScope(scope)
                          setChosenReportActionScope(null)
                        }
                        return
                      }
                      setChosenReportActionScope(scope)
                      if (
                        !applyToAccount &&
                        scope !== 'allOwned' &&
                        scope !== 'none'
                      ) {
                        setDefaultReportActionScope(scope)
                      }
                    }}
                  >
                    {(usePermanentActionedDefault ||
                      (applyToAccount && !messageAccountAction)) && (
                      <option value="none">Keep all reports open</option>
                    )}
                    {showStandardClosureOptions && (
                      <option value="current">
                        {messageAccountAction && !showAccountReportClosure
                          ? 'Keep this message report open'
                          : showNoActionCheckbox
                            ? 'Close this report as actioned'
                            : 'Close this report only'}
                      </option>
                    )}
                    {!usePermanentActionedDefault && !applyToAccount && (
                      <option value="all">
                        Close all open reports on subject
                      </option>
                    )}
                    {showStandardClosureOptions &&
                      (usePermanentActionedDefault ||
                        !messageAccountAction ||
                        showAccountReportClosure) && (
                        <option value="types">
                          Close reports of specific types
                        </option>
                      )}
                    {showAllOwnedOption && (
                      <option value="allOwned">
                        Close all reports on the account and owned subjects
                      </option>
                    )}
                  </Select>
                  <p
                    id="report-closure-help"
                    className="text-xs text-gray-500 dark:text-gray-400"
                  >
                    {reportClosureHelp}
                  </p>
                  {reportActionScope === 'types' && (
                    <ReportTypeMultiselect
                      value={selectedReportTypes}
                      reportTypes={
                        useConfiguredReportTypes
                          ? reportClosureSettings.eligibleActionedReasons
                          : undefined
                      }
                      onChange={
                        useConfiguredReportTypes
                          ? (types) =>
                              setConfiguredReportActionTypes({
                                key: closureOverrideKey,
                                types,
                              })
                          : setReportActionTypes
                      }
                    />
                  )}
                </div>
              )}

              {showNoActionCheckbox && (
                <div className="my-3">
                  <CloseOtherReportsCheckbox
                    includeAllOwned={closeAcrossAccount}
                    isAccount={noActionTarget.startsWith('did:')}
                    excludedReasons={noActionReasons.excludedReasons}
                    checked={noActionOtherReports && !!otherReportsClosure}
                    disabled={!otherReportsClosure}
                    onChange={(event) =>
                      setOtherReportsOverride({
                        key: closureOverrideKey,
                        checked: event.target.checked,
                      })
                    }
                  />
                </div>
              )}

              {submission.error && (
                <div className="my-2">
                  <ActionError error={submission.error} />
                </div>
              )}

              {showRecordAgeWarning && (
                <div className="mb-3">
                  <Alert
                    showIcon
                    type="warning"
                    title="Record age notice"
                    body={recordAgeWarningText}
                  />
                </div>
              )}
              <div className="mt-4 flex flex-row justify-between">
                <ButtonSecondary
                  className="px-4"
                  disabled={submission.isSubmitting}
                  onClick={handleCancelAction}
                >
                  Cancel
                </ButtonSecondary>
                <ButtonPrimary
                  ref={submitButton}
                  type="submit"
                  disabled={
                    submission.isSubmitting ||
                    areLabelsLoading ||
                    areAccountActionsLoading
                  }
                  className="px-4"
                >
                  Submit
                </ButtonPrimary>
              </div>
            </form>
          </div>

          {!!report.actions?.length && (
            <div className="mb-4">
              <h4 className="text-sm font-medium text-gray-700 dark:text-gray-100 mb-2 pb-2 border-b border-gray-200 dark:border-gray-700">
                Actions on this report
              </h4>
              <ModToolProvider>
                {[...report.actions].reverse().map((modEvent) => (
                  <ModEventItem
                    key={modEvent.id}
                    modEvent={modEvent}
                    showContentAuthor={false}
                    showContentPreview={false}
                    showContentDetails={false}
                  />
                ))}
              </ModToolProvider>
            </div>
          )}

          <ActivityTimeline reportId={report.id} />
        </div>
        </div>
      </div>
    </VideoTimestampProvider>
  )
}
