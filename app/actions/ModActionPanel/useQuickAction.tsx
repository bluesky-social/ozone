import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  $Typed,
  ToolsOzoneModerationDefs,
  ToolsOzoneModerationEmitEvent,
} from '@atproto/api'
import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { diffLabels, toLabelVal, isSelfLabel } from '@/common/labels/util'
import { useKeyPressEvent } from 'react-use'
import {
  DAY,
  getDidFromUri,
  HOUR,
  isValidDid,
  parseAtUri,
  pluralize,
  takesKeyboardEvt,
  unique,
} from '@/lib/util'
import { MOD_EVENTS } from '@/mod-event/constants'
import {
  CollectionId,
  getCollectionName,
  useCreateSubjectFromId,
} from '@/reports/helpers/subject'
import {
  useConfigurationContext,
  useLabelerAgent,
  usePermission,
} from '@/shell/ConfigurationContext'
import { getEventFromFormData } from '@/mod-event/helpers/emitEvent'
import { usePolicyListSetting } from '@/setting/policy/usePolicyList'
import { useSeverityLevelSetting } from '@/setting/severity-level/useSeverityLevel'
import { useActionRecommendation } from '@/mod-event/helpers/useActionRecommendation'
import { nameToKey } from '@/setting/policy/utils'
import { useCommunicationTemplateList } from 'components/communication-template/hooks'
import {
  buildEmailEventFromFormData,
  getRecipientsLanguages,
} from '@/email/Composer'
import { useColorScheme } from '@/common/useColorScheme'
import {
  AUTOMATED_ACTION_EMAIL_IDS,
  STRIKE_TO_SUSPENSION_DURATION_IN_HOURS,
  RECORD_AGE_THRESHOLD_DAYS,
  RECORD_AGE_SEVERITY_LEVEL,
  SUBJECT_AGE_WARNING_INCLUDED_POLICIES,
} from '@/lib/constants'
import { useEmailRecipientStatus } from '@/email/useEmailRecipientStatus'
import { TakedownTargetService } from '@/lib/types'
import {
  compileTakedownEmail,
  compileTakedownSubject,
} from './useTakedownEmail'
import { format } from 'date-fns'
import { compileTemplateContent, getTemplate } from '@/email/helpers'
import {
  fetchModActionSubject,
  findMessageStatus,
  getActionLabels,
} from './subjectQuery'
import { getMessageAccountAction } from './messageAccountAction'
import { hasNoActionTag } from '@/subject/NoActionWarning'
import {
  ACCOUNT_SUBJECT,
  CONVERSATION_SUBJECT,
  MESSAGE_SUBJECT,
  RECORD_SUBJECT,
} from '@/setting/report-closure/reportClosureConfig'

export type QuickActionProps = {
  subject: string
  setSubject: (subject: string) => void
  subjectOptions?: string[]
  report?: { subject: string; eventId: number; reportedBy: string }
  applyToAccount?: boolean
  onSubmit: (
    vals: ToolsOzoneModerationEmitEvent.InputSchema,
    options?: { supplementalLabelEvent?: boolean },
  ) => Promise<void>
}

const hasAutomatedEmailTemplates = Object.values(
  AUTOMATED_ACTION_EMAIL_IDS,
).some(Boolean)

function isSubjectOlderThanThreshold(
  createdAt: string | undefined,
  thresholdDays: number | undefined,
) {
  if (!createdAt || thresholdDays === undefined) return false

  const createdAtMs = Date.parse(createdAt)
  return (
    Number.isFinite(createdAtMs) &&
    Date.now() - createdAtMs > thresholdDays * DAY
  )
}

function getSubjectAgeWarningText(
  thresholdDays: number | undefined,
  severityLevelName: string | undefined,
) {
  if (thresholdDays === undefined) return ''

  const severityText = severityLevelName
    ? `${severityLevelName} is the default severity level.`
    : 'Take caution when actioning.'

  return `This is more than ${pluralize(thresholdDays, 'day')} old. ${severityText}`
}

export const useQuickAction = (
  props: QuickActionProps & {
    onCancel: () => void
  },
) => {
  const { config } = useConfigurationContext()
  const queryClient = useQueryClient()
  const labelerAgent = useLabelerAgent()
  const accountDid = labelerAgent.assertDid
  const { theme } = useColorScheme()

  const { subject, setSubject, subjectOptions, onCancel, onSubmit } = props
  const [submission, setSubmission] = useState<{
    isSubmitting: boolean
    error: string
  }>({ isSubmitting: false, error: '' })
  const [modEventType, setModEventType] = useState<string>(
    MOD_EVENTS.ACKNOWLEDGE,
  )

  const subjectDid = getDidFromUri(subject)
  const messageAccountAction = getMessageAccountAction(subject, modEventType)
  const applyToAccount = !!props.applyToAccount || !!messageAccountAction
  const isMessageSubject =
    parseAtUri(subject)?.collection === CollectionId.Message
  // Extract the DID from the subject for account-level events
  const { data: subjectStatus, refetch: refetchSubjectStatus } =
    useSubjectStatusQuery(subject, props.report)

  const {
    data: { record, repo, profile, labels: messageLabels } = {},
    refetch: refetchSubject,
    isFetching: isFetchingSubject,
    isError: subjectQueryFailed,
  } = useSubjectQuery(subject)

  const isSubjectDid = subject.startsWith('did:')
  const isAccountAction = isSubjectDid || applyToAccount
  const ownerStatus =
    (isSubjectDid ? subjectStatus : record?.repo?.moderation?.subjectStatus) ??
    repo?.moderation?.subjectStatus
  const { data: fallbackOwnerStatus } = useSubjectStatusQuery(
    subjectDid,
    undefined,
    !isSubjectDid &&
      !!isValidDid(subjectDid) &&
      !ownerStatus &&
      !isFetchingSubject,
  )
  const owningAccountHasNoAction = hasNoActionTag(
    ownerStatus ?? fallbackOwnerStatus,
  )
  const recordCreatedAt =
    typeof record?.value?.createdAt === 'string'
      ? record.value.createdAt
      : undefined

  const recipientLanguages = getRecipientsLanguages(repo)

  const isReviewClosed =
    subjectStatus?.reviewState === ToolsOzoneModerationDefs.REVIEWCLOSED
  const isEscalated =
    subjectStatus?.reviewState === ToolsOzoneModerationDefs.REVIEWESCALATED
  const isAppealed = !!subjectStatus?.appealed

  const {
    data: accountForLabels,
    isFetching: isFetchingAccountForLabels,
    isError: accountLabelsQueryFailed,
  } = useQuery({
    queryKey: ['modActionAccountForLabels', subjectDid],
    enabled: applyToAccount && !isSubjectDid && !isMessageSubject,
    queryFn: async () => {
      const { data } = await labelerAgent.tools.ozone.moderation.getRepo({
        did: subjectDid,
      })
      return data
    },
  })
  const targetAccount = isMessageSubject ? repo : accountForLabels
  const allLabels = getActionLabels({
    applyToAccount,
    isSubjectDid,
    isMessageSubject,
    targetAccount,
    messageLabels,
    repo,
    record,
  })
  const currentLabels = allLabels.map((label) =>
    toLabelVal(label, repo?.did ?? record?.repo.did),
  )
  // Track only the details needed for UI rendering
  const [policyDetails, setPolicyDetails] = useState<{
    severityLevels?: Record<
      string,
      {
        description: string
        isDefault: boolean
        targetServices?: TakedownTargetService[]
      }
    >
  } | null>(null)
  const [severityLevelStrikeCount, setSeverityLevelStrikeCount] = useState<
    number | null
  >(null)
  const [selectedPolicyName, setSelectedPolicyName] = useState<string>('')
  const [selectedSeverityLevelName, setSelectedSeverityLevelName] =
    useState<string>('')
  const [hasManuallySelectedSeverity, setHasManuallySelectedSeverity] =
    useState(false)
  const [targetServices, setTargetServices] = useState<TakedownTargetService[]>(
    ['appview'],
  )

  const { data: policyData } = usePolicyListSetting()
  const { data: severityLevelData } = useSeverityLevelSetting(labelerAgent)
  const {
    strikeData,
    currentStrikes,
    getRecommendedAction,
    getLastContentTakedownDetails,
    strikeDataError,
  } = useActionRecommendation(
    labelerAgent,
    isMessageSubject && applyToAccount ? subjectDid : subject,
    severityLevelData?.value,
  )

  // Reusable handler for policy selection
  const handlePolicySelect = (policyName: string) => {
    const policyKey = nameToKey(policyName)
    const policy = policyData?.value?.[policyKey]
    setPolicyDetails(policy ? { severityLevels: policy.severityLevels } : null)
    setSeverityLevelStrikeCount(null)
    setSelectedPolicyName(policyName)
    setSelectedSeverityLevelName('')
    setHasManuallySelectedSeverity(false)
  }

  // Reusable handler for severity level selection
  const handleSeverityLevelSelect = useCallback(
    (levelName: string) => {
      const levelKey = nameToKey(levelName)
      const level = severityLevelData?.value?.[levelKey]
      setSeverityLevelStrikeCount(
        level?.strikeCount !== undefined ||
          level?.firstOccurrenceStrikeCount !== undefined
          ? (level.strikeCount ?? 0)
          : null,
      )
      setSelectedSeverityLevelName(levelName)

      // Update targetServices based on policy configuration for this severity level
      const configuredServices =
        policyDetails?.severityLevels?.[levelName]?.targetServices
      if (configuredServices && configuredServices.length > 0) {
        setTargetServices(configuredServices)
      } else {
        // Default to appview if not configured
        setTargetServices(['appview'])
      }
    },
    [policyDetails?.severityLevels, severityLevelData?.value],
  )

  const handleManualSeverityLevelSelect = () => {
    if (modEventType === MOD_EVENTS.TAKEDOWN) {
      setHasManuallySelectedSeverity(true)
    }
  }

  // Reset policy/severity level selection when event type changes
  // For reversals, auto-select from last takedown event
  useEffect(() => {
    if (modEventType !== MOD_EVENTS.REVERSE_TAKEDOWN) {
      return
    }

    const lastDetails = getLastContentTakedownDetails(subjectStatus?.subject)
    if (!lastDetails?.policy || !lastDetails?.severityLevel) {
      return
    }

    // TODO: /reports/id page 404s

    if (lastDetails.policy) {
      setSelectedPolicyName(lastDetails.policy)
    }
    const policyKey = nameToKey(lastDetails.policy)
    const policy = policyData?.value?.[policyKey]
    setPolicyDetails(policy ? { severityLevels: policy.severityLevels } : null)

    if (!isAccountAction) {
      setSelectedSeverityLevelName(lastDetails.severityLevel)
      if (lastDetails.strikeCount) {
        setSeverityLevelStrikeCount(lastDetails.strikeCount)
      }
    }
  }, [modEventType, subjectStatus?.subject, strikeData, applyToAccount])

  const isEmailEvent = modEventType === MOD_EVENTS.EMAIL
  const isTagEvent = modEventType === MOD_EVENTS.TAG
  const isLabelEvent = modEventType === MOD_EVENTS.LABEL
  const areLabelsLoading =
    isLabelEvent &&
    (applyToAccount && !isSubjectDid
      ? isMessageSubject
        ? isFetchingSubject
        : isFetchingAccountForLabels
      : false)
  const areAccountActionsLoading =
    isMessageSubject && applyToAccount && isFetchingSubject
  const isDivertEvent = modEventType === MOD_EVENTS.DIVERT
  const isMuteEvent = modEventType === MOD_EVENTS.MUTE
  const isMuteReporterEvent = modEventType === MOD_EVENTS.MUTE_REPORTER
  const isPriorityScoreEvent = modEventType === MOD_EVENTS.SET_PRIORITY
  const isCommentEvent = modEventType === MOD_EVENTS.COMMENT
  const isTakedownEvent = modEventType === MOD_EVENTS.TAKEDOWN
  const isMessageTakedown =
    isMessageSubject && isTakedownEvent && !applyToAccount
  const isMessageAccountTakedown =
    isMessageSubject && isTakedownEvent && applyToAccount
  const isAckEvent = modEventType === MOD_EVENTS.ACKNOWLEDGE
  const isReverseTakedownEvent = modEventType === MOD_EVENTS.REVERSE_TAKEDOWN
  const isAgeAssuranceOverrideEvent =
    modEventType === MOD_EVENTS.AGE_ASSURANCE_OVERRIDE
  const isBeyondRecordAgeThreshold = isSubjectOlderThanThreshold(
    recordCreatedAt,
    RECORD_AGE_THRESHOLD_DAYS,
  )
  const isAgeAction = isTakedownEvent
  const showRecordAgeWarning = isBeyondRecordAgeThreshold && isAgeAction
  const configuredAgeSeverityLevelNames =
    isBeyondRecordAgeThreshold && !isSubjectDid && RECORD_AGE_SEVERITY_LEVEL
      ? [RECORD_AGE_SEVERITY_LEVEL]
      : []
  const isAgeSeverityDefaultIncludedForPolicy =
    !!selectedPolicyName &&
    SUBJECT_AGE_WARNING_INCLUDED_POLICIES.some(
      (policyName) => nameToKey(policyName) === nameToKey(selectedPolicyName),
    )
  const findConfiguredSeverityLevel = (configuredLevelName?: string) =>
    configuredLevelName && isAgeSeverityDefaultIncludedForPolicy
      ? Object.keys(severityLevelData?.value ?? {}).find(
          (levelName) =>
            nameToKey(levelName) === nameToKey(configuredLevelName),
        )
      : undefined
  const configuredSeverityLevelNames = configuredAgeSeverityLevelNames
    .map(findConfiguredSeverityLevel)
    .filter((levelName): levelName is string => !!levelName)
  const policyDefaultSeverityLevelName =
    Object.entries(policyDetails?.severityLevels ?? {}).find(
      ([, level]) => level.isDefault,
    )?.[0] ?? Object.keys(policyDetails?.severityLevels ?? {})[0]
  const recordAgeWarningSeverityLevelName =
    findConfiguredSeverityLevel(RECORD_AGE_SEVERITY_LEVEL) ??
    policyDefaultSeverityLevelName ??
    (isAgeSeverityDefaultIncludedForPolicy
      ? RECORD_AGE_SEVERITY_LEVEL
      : undefined)
  const preferredSeverityLevelName =
    isTakedownEvent &&
    !hasManuallySelectedSeverity &&
    configuredSeverityLevelNames.length > 0
      ? configuredSeverityLevelNames[0]
      : undefined
  const recordAgeWarningText = getSubjectAgeWarningText(
    RECORD_AGE_THRESHOLD_DAYS,
    recordAgeWarningSeverityLevelName,
  )
  useEffect(() => {
    setHasManuallySelectedSeverity(false)
  }, [subject])
  const shouldShowDurationInHoursField =
    (isTakedownEvent && !isMessageTakedown) ||
    isMuteEvent ||
    isMuteReporterEvent ||
    isLabelEvent ||
    isTagEvent
  const canManageChat = usePermission('canManageChat')
  const canTakedown = usePermission('canTakedown')
  const canSendEmail = usePermission('canSendEmail')

  // Get action recommendation whenever policy, severity level, or strike count changes
  // Only show recommendations for record-level subjects with severity levels
  const eventNeedsActionRecommendation =
    isTakedownEvent || isReverseTakedownEvent || isEmailEvent

  const actionRecommendation =
    eventNeedsActionRecommendation &&
    selectedPolicyName &&
    selectedSeverityLevelName
      ? getRecommendedAction(
          severityLevelStrikeCount,
          selectedSeverityLevelName
            ? severityLevelData?.value?.[selectedSeverityLevelName]
            : undefined,
          selectedPolicyName,
          isReverseTakedownEvent, // Pass true for negative strikes
          (ownerStatus ?? fallbackOwnerStatus)?.suspendUntil,
        )
      : null

  const willTakedownAccount = !!(
    isTakedownEvent &&
    !isSubjectDid &&
    !applyToAccount &&
    actionRecommendation?.thresholdCrossed &&
    (actionRecommendation.isPermanent ||
      actionRecommendation.suspensionDurationInHours !== null)
  )
  const willPermanentlyTakedownAccount =
    willTakedownAccount && !!actionRecommendation?.isPermanent

  const [selectedTakedownDuration, setSelectedTakedownDuration] = useState<
    string | null
  >(null)
  const [contentTakedownDuration, setContentTakedownDuration] = useState('0')
  useEffect(() => {
    setContentTakedownDuration('0')
  }, [subject, modEventType, applyToAccount])
  useEffect(() => {
    setSelectedTakedownDuration(null)
  }, [
    subject,
    modEventType,
    applyToAccount,
    selectedPolicyName,
    selectedSeverityLevelName,
  ])

  // Only preselect a temporary suspension. Permanent requires an explicit choice.
  const recommendedMessageDuration = actionRecommendation?.thresholdCrossed
    ? actionRecommendation.suspensionDurationInHours
    : null
  const messageDuration =
    selectedTakedownDuration ?? String(recommendedMessageDuration || '')
  const accountTakedownDuration = isMessageAccountTakedown
    ? messageDuration
    : selectedTakedownDuration ??
      String(actionRecommendation?.suspensionDurationInHours ?? 0)
  const isPermanentAccountTakedown =
    willPermanentlyTakedownAccount ||
    (isTakedownEvent && isAccountAction && accountTakedownDuration === '0')
  const actionTargets = [
    {
      subjectType: isAccountAction
        ? ACCOUNT_SUBJECT
        : isMessageSubject
          ? MESSAGE_SUBJECT
          : parseAtUri(subject)?.collection === CollectionId.Convo
            ? CONVERSATION_SUBJECT
            : RECORD_SUBJECT,
      durationInHours: isTakedownEvent
        ? Number(
            isAccountAction
              ? accountTakedownDuration || '-1'
              : contentTakedownDuration,
          )
        : undefined,
    },
    ...(willPermanentlyTakedownAccount
      ? [{ subjectType: ACCOUNT_SUBJECT, durationInHours: 0 }]
      : []),
  ]
  const shouldControlTakedownDuration =
    isMessageAccountTakedown ||
    (!!props.report && isTakedownEvent && !isMessageTakedown)
  const takedownDurationProps = shouldControlTakedownDuration
    ? {
        value: isAccountAction
          ? accountTakedownDuration
          : contentTakedownDuration,
        includeStrikeSuspensionDurations: isAccountAction,
        onChange: (event: ChangeEvent<HTMLSelectElement>) =>
          (isAccountAction
            ? setSelectedTakedownDuration
            : setContentTakedownDuration)(event.target.value),
      }
    : undefined

  // When action recommendation changes, if we're taking down an account,
  // we need to automatically select the suspension duration based policy and sev level
  useEffect(() => {
    if (
      isAccountAction &&
      !shouldControlTakedownDuration &&
      durationSelectorRef.current &&
      actionRecommendation?.suspensionDurationInHours !== undefined
    ) {
      durationSelectorRef.current.value = String(
        actionRecommendation?.suspensionDurationInHours ?? 0,
      )
    }
  }, [
    isAccountAction,
    shouldControlTakedownDuration,
    actionRecommendation?.suspensionDurationInHours,
  ])

  // Only load email template and related data if there's at least 1 template ID configured for automated emails
  const needsAutomatedEmail =
    isTakedownEvent && canSendEmail && hasAutomatedEmailTemplates

  const { data: communicationTemplates } = useCommunicationTemplateList({
    enabled: needsAutomatedEmail,
  })

  const automatedEmailTemplate = AUTOMATED_ACTION_EMAIL_IDS.strike
    ? communicationTemplates?.find(
        (tpl) => tpl.id === AUTOMATED_ACTION_EMAIL_IDS.strike,
      )
    : undefined

  // Only check recipient status if we have automated email templates configured
  const emailRecipientStatus = useEmailRecipientStatus(
    needsAutomatedEmail ? subjectDid : undefined,
  )
  const showAutomatedEmailComposer =
    !!automatedEmailTemplate &&
    isTakedownEvent &&
    !emailRecipientStatus?.cantReceive
  const showCantEmailError =
    !!automatedEmailTemplate &&
    isTakedownEvent &&
    emailRecipientStatus?.cantReceive

  // navigate to next or prev report
  const navigateQueue = (delta: 1 | -1) => {
    const len = subjectOptions?.length
    if (len) {
      // if we have a next report, go to it
      const currentSubjectIndex = subjectOptions.indexOf(subject)
      if (currentSubjectIndex !== -1) {
        const nextSubjectIndex = (currentSubjectIndex + len + delta) % len // loop around if we're at the end
        setSubject(subjectOptions[nextSubjectIndex])
      } else {
        setSubject(subjectOptions[0])
      }
    } else {
      // otherwise, just close the panel
      onCancel()
    }
  }
  // Left/right arrows to nav through report subjects
  const evtRef = useRef({ navigateQueue })
  useEffect(() => {
    evtRef.current = { navigateQueue }
  })
  useEffect(() => {
    const downHandler = (ev: WindowEventMap['keydown']) => {
      if (
        ev.key !== 'ArrowLeft' &&
        ev.key !== 'ArrowRight' &&
        ev.key !== 'ArrowDown' &&
        ev.key !== 'ArrowUp'
      ) {
        return
      }
      if (takesKeyboardEvt(ev.target)) {
        return
      }
      evtRef.current.navigateQueue(
        ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 1,
      )
    }
    window.addEventListener('keydown', downHandler)
    return () => {
      window.removeEventListener('keydown', downHandler)
    }
  }, [])

  const createSubjectFromId = useCreateSubjectFromId()

  // on form submit
  const onFormSubmit = async (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault()
    const form = ev.currentTarget
    try {
      setSubmission({ isSubmitting: true, error: '' })
      if (areLabelsLoading) {
        throw new Error('Labels are still loading. Try again in a moment.')
      }
      if (isMessageSubject && applyToAccount && (!repo || subjectQueryFailed)) {
        throw new Error('Could not load the account for this action')
      }
      if (
        modEventType === MOD_EVENTS.LABEL &&
        applyToAccount &&
        !isSubjectDid &&
        (!targetAccount ||
          (isMessageSubject ? subjectQueryFailed : accountLabelsQueryFailed))
      ) {
        throw new Error('Could not load labels for the selected subject')
      }
      const formData = new FormData(form)
      if (isMessageAccountTakedown && !formData.get('durationInHours')) {
        throw new Error('Select a duration for the account takedown.')
      }
      const nextLabels = String(formData.get('labels'))!.split(',')
      const shouldMoveToNextSubject = formData.get('moveToNextSubject') === '1'

      const { subject: subjectInfo, record: recordInfo } =
        await createSubjectFromId(
          applyToAccount &&
            !isSubjectDid &&
            (isMessageSubject || modEventType === MOD_EVENTS.LABEL)
            ? subjectDid
            : subject,
          props.report,
        )

      const subjectBlobCids = formData
        .getAll('subjectBlobCids')
        .map((cid) => String(cid))

      const coreEvent = getEventFromFormData(
        modEventType,
        formData,
        subjectStatus || undefined,
      )

      // For non-account takedowns, we never need the targetServices field
      // however, due to non account takedown, there may be account level suspension/takedown
      // where we do need to specify targetServices so let's keep the form data around to use later on
      const targetServices = coreEvent['targetServices']
      if (!isSubjectDid && !applyToAccount) {
        delete coreEvent['targetServices']
      }

      if (isDivertEvent && !subjectBlobCids.length) {
        throw new Error('blob-selection-required')
      }

      if (
        ToolsOzoneModerationDefs.isModEventTakedown(coreEvent) &&
        !coreEvent.policies
      ) {
        throw new Error('policy-selection-required')
      }
      if (
        isMessageTakedown &&
        ToolsOzoneModerationDefs.isModEventTakedown(coreEvent)
      ) {
        delete coreEvent.durationInHours
      }

      // The optional follow-up acts on the displayed message, not the account.
      // Resolve it before submitting the account action to avoid a partial action.
      const reviewSubject =
        messageAccountAction &&
        (formData.get('additionalAcknowledgeEvent') ||
          formData.get('additionalResolveAppealEvent'))
          ? (await createSubjectFromId(subject, props.report)).subject
          : subjectInfo

      if (ToolsOzoneModerationDefs.isModEventLabel(coreEvent)) {
        const labels = diffLabels(
          // Make sure we don't try to negate self labels, and deduplicate
          // by value to avoid sending duplicate negations for a given label when
          // two labelers (e.g. own + external) have applied the same label value
          unique(currentLabels.filter((label) => !isSelfLabel(label))),
          nextLabels,
        )
        coreEvent.createLabelVals = labels.createLabelVals
        coreEvent.negateLabelVals = labels.negateLabelVals
        const labelEvents: ToolsOzoneModerationEmitEvent.InputSchema[] = []

        if (recordInfo?.labels?.length && 'cid' in subjectInfo) {
          const negatingLabelsByCid = new Map<string, Set<string>>()
          const currentCidNegations = new Set(labels.negateLabelVals)
          for (const label of labels.negateLabelVals) {
            const existing = recordInfo.labels.filter(
              ({ val, src }) => val === label && src !== recordInfo.repo.did,
            )
            for (const { cid } of existing) {
              if (!cid || cid === subjectInfo.cid) continue
              if (!negatingLabelsByCid.has(cid)) {
                negatingLabelsByCid.set(cid, new Set())
              }
              negatingLabelsByCid.get(cid)!.add(label)
            }
            // A label can exist on both old and current CIDs. Only remove it
            // from the current event when all matching labels use older CIDs.
            if (
              existing.length &&
              existing.every(({ cid }) => cid && cid !== subjectInfo.cid)
            ) {
              currentCidNegations.delete(label)
            }
          }
          coreEvent.negateLabelVals = Array.from(currentCidNegations)
          for (const [labelCid, labelVals] of negatingLabelsByCid) {
            const labelSubject = { ...subjectInfo, cid: labelCid }
            labelEvents.push({
              subject: labelSubject,
              createdBy: accountDid,
              subjectBlobCids,
              event: {
                ...coreEvent,
                createLabelVals: [],
                negateLabelVals: Array.from(labelVals),
              },
            })
          }
        }

        if (
          coreEvent.negateLabelVals.length ||
          coreEvent.createLabelVals.length
        ) {
          labelEvents.push({
            subject: subjectInfo,
            createdBy: accountDid,
            subjectBlobCids,
            event: coreEvent,
          })
        }

        // Finish older-CID removals before closing the report on the final
        // event. If a removal fails, do not submit the report-closing event.
        let submittedLabelEvents = 0
        try {
          for (const [index, event] of labelEvents.entries()) {
            if (index < labelEvents.length - 1) {
              await onSubmit(event, { supplementalLabelEvent: true })
            } else {
              await onSubmit(event)
            }
            submittedLabelEvents++
          }
        } catch (error) {
          if (submittedLabelEvents > 0) {
            await Promise.allSettled([
              refetchSubject(),
              refetchSubjectStatus(),
              queryClient.invalidateQueries({ queryKey: ['modEventList'] }),
            ])
            throw new Error(
              `Some label changes were applied before an error. Check the labels and report before retrying. ${error instanceof Error ? error.message : String(error)}`,
            )
          }
          throw error
        }
      } else {
        await onSubmit({
          subject: subjectInfo,
          createdBy: accountDid,
          subjectBlobCids,
          event: coreEvent,
        })

        // If this is a content takedown and we have reached a suspension/ban threshold,
        // emit an additional account-level takedown event
        if (
          ToolsOzoneModerationDefs.isModEventTakedown(coreEvent) &&
          willTakedownAccount &&
          actionRecommendation
        ) {
          const accountEvent: $Typed<ToolsOzoneModerationDefs.ModEventTakedown> =
            {
              $type: MOD_EVENTS.TAKEDOWN,
              comment: coreEvent.comment,
              policies: coreEvent.policies,
              severityLevel: coreEvent.severityLevel,
            }

          // Only set durationInHours if not permanent (for suspensions)
          if (
            !actionRecommendation.isPermanent &&
            actionRecommendation.suspensionDurationInHours
          ) {
            accountEvent.durationInHours =
              actionRecommendation.suspensionDurationInHours
          }

          // Add targetServices if present in the original event
          if (targetServices) {
            accountEvent.targetServices = targetServices
          }

          try {
            await onSubmit({
              subject: {
                $type: 'com.atproto.admin.defs#repoRef',
                did: subjectDid,
              },
              createdBy: accountDid,
              event: accountEvent,
            })
          } catch (error) {
            throw new Error(
              `The ${isMessageTakedown ? 'message' : 'record'} takedown was submitted, but the account takedown or report updates may not have completed. Check both before retrying. ${error instanceof Error ? error.message : String(error)}`,
            )
          }
        }

        if (showAutomatedEmailComposer && emailContent) {
          const emailEvent = await buildEmailEventFromFormData(
            formData,
            emailContent,
          )

          await onSubmit({
            subject: {
              $type: 'com.atproto.admin.defs#repoRef',
              did: subjectDid,
            },
            createdBy: accountDid,
            event: emailEvent,
          })
        }

        // If this is a REVERSE_TAKEDOWN and we've crossed a suspension threshold (going down),
        // emit an account-level REVERSE_TAKEDOWN, and potentially an adjusted TAKEDOWN
        if (
          ToolsOzoneModerationDefs.isModEventReverseTakedown(coreEvent) &&
          !isSubjectDid &&
          !applyToAccount &&
          actionRecommendation?.needsReverseTakedown
        ) {
          // First, emit account-level REVERSE_TAKEDOWN to remove current suspension
          await onSubmit({
            subject: {
              $type: 'com.atproto.admin.defs#repoRef',
              did: subjectDid,
            },
            createdBy: accountDid,
            event: {
              $type: MOD_EVENTS.REVERSE_TAKEDOWN,
              comment: `Strike reduction - reversing account suspension`,
            },
          })

          // If user still deserves a lower-tier suspension, emit adjusted TAKEDOWN
          if (
            actionRecommendation.adjustedTakedownDurationInHours !==
              undefined &&
            actionRecommendation.adjustedTakedownDurationInHours > 0
          ) {
            const adjustedTakedownEvent: any = {
              $type: MOD_EVENTS.TAKEDOWN,
              comment: `Re-applying suspension at reduced level (adjusted for time served)`,
              durationInHours:
                actionRecommendation.adjustedTakedownDurationInHours,
              policies: coreEvent.policies,
            }

            // Add targetServices if present in the original event
            if ('targetServices' in coreEvent && targetServices) {
              adjustedTakedownEvent.targetServices = targetServices
            }

            await onSubmit({
              subject: {
                $type: 'com.atproto.admin.defs#repoRef',
                did: subjectDid,
              },
              createdBy: accountDid,
              event: adjustedTakedownEvent,
            })
          }
        }
      }

      if (formData.get('additionalAcknowledgeEvent')) {
        await onSubmit({
          subject: reviewSubject,
          createdBy: accountDid,
          subjectBlobCids,
          // We want the comment from label and other params like label val etc. to NOT be associated with the ack event
          // But leave a specific keyword to indicate that the previous action was definitive
          event: {
            $type: MOD_EVENTS.ACKNOWLEDGE,
            comment: '[DEFINITIVE_PREVIOUS_ACTION]',
          },
        })
      }

      if (formData.get('additionalResolveAppealEvent')) {
        await onSubmit({
          subject: reviewSubject,
          createdBy: accountDid,
          subjectBlobCids,
          event: {
            $type: MOD_EVENTS.RESOLVE_APPEAL,
            comment: '[RESOLVING_APPEAL_DUE_TO_PREVIOUS_ACK_ACTION]',
          },
        })
      }

      await Promise.all([
        refetchSubjectStatus(),
        refetchSubject(),
        queryClient.invalidateQueries({ queryKey: ['modEventList'] }),
        isMessageSubject && (isTakedownEvent || isReverseTakedownEvent)
          ? queryClient.invalidateQueries({
              queryKey: ['strikeEvents', subjectDid],
            })
          : undefined,
        queryClient.invalidateQueries({
          queryKey: ['modActionAccountForLabels', subjectDid],
        }),
      ])

      // After successful submission, reset the form state to clear inputs for previous submission
      form.reset()
      // This state is not kept in the form and driven by state so we need to reset it manually after submission
      // If previous event was takedown and not immediately moving to next subject, moderators are most like to send a follow up email so default to email event
      const eventMayNeedEmail =
        ToolsOzoneModerationDefs.isModEventTakedown(coreEvent) ||
        ToolsOzoneModerationDefs.isModEventReverseTakedown(coreEvent) ||
        ToolsOzoneModerationDefs.isModEventLabel(coreEvent)

      setModEventType(
        eventMayNeedEmail &&
          !shouldMoveToNextSubject &&
          canSendEmail &&
          isSubjectDid &&
          !showAutomatedEmailComposer
          ? MOD_EVENTS.EMAIL
          : MOD_EVENTS.ACKNOWLEDGE,
      )
      shouldMoveToNextSubject && navigateQueue(1)
      setSubmission({ error: '', isSubmitting: false })
    } catch (err) {
      setSubmission({ error: (err as Error).message, isSubmitting: false })
    }
  }

  const handleEmailSubmit = async (event) => {
    try {
      setSubmission({ isSubmitting: true, error: '' })

      // Augment email event with policy, severity level, strike count, and targetServices
      const augmentedEvent: any = { ...event }
      if (selectedPolicyName) {
        augmentedEvent.policies = [selectedPolicyName]
      }
      if (selectedSeverityLevelName) {
        augmentedEvent.severityLevel = selectedSeverityLevelName
      }
      if (severityLevelStrikeCount !== null) {
        // Use actualStrikesToApply from recommendation if available (accounts for strikeOnOccurrence)
        augmentedEvent.strikeCount =
          actionRecommendation?.actualStrikesToApply ?? severityLevelStrikeCount
      }
      if (targetServices && targetServices.length > 0) {
        augmentedEvent.targetServices = targetServices
      }

      await onSubmit({
        event: augmentedEvent,
        subject: {
          $type: 'com.atproto.admin.defs#repoRef',
          did: subject,
        },
        createdBy: accountDid,
      })
      // email event does not change the subject status so only need to refetch mod event list
      queryClient.invalidateQueries({ queryKey: ['modEventList'] })
      setModEventType(MOD_EVENTS.ACKNOWLEDGE)
      setSubmission({ isSubmitting: false, error: '' })
    } catch (err) {
      setSubmission({ error: (err as Error).message, isSubmitting: false })
    }
  }

  const [selectedAgeAssuranceState, setSelectedAgeAssuranceState] = useState('')
  const emailSubjectField = useRef<HTMLInputElement>(null)
  const [emailContent, setEmailContent] = useState<string | undefined>('')
  const durationSelectorRef = useRef<HTMLSelectElement>(null)

  // Keyboard shortcuts for action types
  const submitButton = useRef<HTMLButtonElement>(null)
  const moveToNextSubjectRef = useRef<HTMLInputElement>(null)
  const submitForm = () => {
    if (!submitButton.current) return
    submitButton.current.click()
  }
  const submitAndGoNext = () => {
    moveToNextSubjectRef.current?.setAttribute('value', '1')
    submitForm()
  }
  useKeyPressEvent('c', safeKeyHandler(onCancel))
  useKeyPressEvent(
    's',
    safeKeyHandler((e) => {
      e.stopImmediatePropagation()
      submitForm()
    }),
  )
  useKeyPressEvent('n', safeKeyHandler(submitAndGoNext))
  useKeyPressEvent(
    'a',
    safeKeyHandler(() => {
      setModEventType(MOD_EVENTS.ACKNOWLEDGE)
    }),
  )
  useKeyPressEvent(
    'l',
    safeKeyHandler(() => {
      setModEventType(MOD_EVENTS.LABEL)
    }),
  )
  useKeyPressEvent(
    'e',
    safeKeyHandler(() => {
      setModEventType(MOD_EVENTS.ESCALATE)
    }),
  )
  useKeyPressEvent(
    't',
    canTakedown
      ? safeKeyHandler(() => {
          setModEventType(MOD_EVENTS.TAKEDOWN)
        })
      : undefined,
  )

  useEffect(() => {
    if (selectedPolicyName && automatedEmailTemplate) {
      onEmailTemplateSelect(automatedEmailTemplate.name)
    }
  }, [
    actionRecommendation?.isPermanent,
    actionRecommendation?.suspensionDurationInHours,
    automatedEmailTemplate,
    subject,
    isAccountAction,
    messageAccountAction,
    selectedPolicyName,
    selectedSeverityLevelName,
  ])

  const onEmailTemplateSelect = (templateName: string) => {
    // When templates are changed, force reset message
    const template =
      getTemplate(templateName, communicationTemplates || []) ||
      communicationTemplates?.[0]

    // If the selected tpl is NOT the automated template, it usually means user wants to use a custom tpl
    if (template?.id && template?.id !== automatedEmailTemplate?.id) {
      const content = compileTemplateContent(template.contentMarkdown, {
        handle:
          repo?.handle || subjectStatus?.subjectRepoHandle || profile?.handle,
      })
      setEmailContent(content)
      if (emailSubjectField.current) {
        emailSubjectField.current.value =
          template.subject || 'Bluesky Account Behavior'
      }
      return
    }

    const policyKey = nameToKey(selectedPolicyName)
    const policy = policyData?.value?.[policyKey]
    const severityLevelKey = nameToKey(selectedSeverityLevelName)
    const severityLevel = severityLevelData?.value?.[severityLevelKey]
    const suspensionDuration = actionRecommendation?.suspensionDurationInHours
      ? pluralize(
          (actionRecommendation.suspensionDurationInHours * HOUR) / DAY,
          'day',
        )
      : undefined
    const nextThresholdSuspensionDurationInHours =
      actionRecommendation?.nextThreshold &&
      STRIKE_TO_SUSPENSION_DURATION_IN_HOURS[actionRecommendation.nextThreshold]
    const nextThresholdSuspensionDuration =
      nextThresholdSuspensionDurationInHours
        ? pluralize(
            (nextThresholdSuspensionDurationInHours * HOUR) / DAY,
            'day',
          )
        : undefined
    const isFirstSev1ForPolicy =
      !!severityLevel?.strikeCount &&
      !!severityLevel?.strikeOnOccurrence &&
      severityLevel.strikeOnOccurrence > 0 &&
      !actionRecommendation?.actualStrikesToApply

    const emailSubject = compileTakedownSubject({
      suspensionDuration,
      isFirstSev1ForPolicy,
      thresholdCrossed: actionRecommendation?.thresholdCrossed,
    })
    const content = compileTakedownEmail({
      subjectName: isAccountAction
        ? 'account'
        : isMessageSubject
          ? 'message'
          : getCollectionName(subject.split('/')[3] || ''),
      recordContent:
        !isAccountAction && !isMessageSubject && record?.value?.text
          ? `${record.value.text}`
          : undefined,
      handle:
        repo?.handle || subjectStatus?.subjectRepoHandle || profile?.handle,
      totalStrikes: actionRecommendation?.totalStrikes ?? currentStrikes,
      previousStrikes: currentStrikes,
      suspensionDuration,
      suspensionEndDate: actionRecommendation?.suspensionDurationInHours
        ? format(
            new Date(
              Date.now() +
                actionRecommendation.suspensionDurationInHours * HOUR,
            ),
            'do MMM, yyyy',
          )
        : undefined,
      isPermanent: actionRecommendation?.isPermanent,
      policyConfig: policy ?? undefined,
      severityLevelConfig: severityLevel,
      thresholdCrossed: actionRecommendation?.thresholdCrossed,
      isSuspensionRefresh: actionRecommendation?.isSuspensionRefresh,
      nextThreshold: actionRecommendation?.nextThreshold,
      nextThresholdSuspensionDuration,
      // Only when we are applying a policy where strike will be applied on repeat occurrence
      // but the current action is not applying any strikes
      isFirstSev1ForPolicy,
    })

    // TODO: typing here is super slow in the editor so we may need to debounce this somewhere
    setEmailContent(content)
    if (emailSubjectField.current) {
      emailSubjectField.current.value = emailSubject
    }
  }

  return {
    config,
    submission,
    navigateQueue,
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
    canManageChat,
    currentLabels,
    allLabels,
    messageLabelsUnavailable:
      isMessageSubject && !applyToAccount && !messageLabels,
    isFetchingSubject,
    repo,
    modEventType,
    shouldShowDurationInHoursField,
    isLabelEvent,
    areLabelsLoading,
    areAccountActionsLoading,
    isMuteEvent,
    isTakedownEvent,
    isAppealed,
    isPriorityScoreEvent,
    policyData,
    setModEventType,
    setPolicyDetails,
    setSeverityLevelStrikeCount,
    setSelectedPolicyName,
    setSelectedSeverityLevelName,
    policyDetails,
    strikeData,
    strikeDataError,
    currentStrikes,
    actionRecommendation,
    willPermanentlyTakedownAccount,
    isAgeAssuranceOverrideEvent,
    severityLevelStrikeCount,
    isMuteReporterEvent,
    isTagEvent,
    isEmailEvent,
    isReverseTakedownEvent,
    selectedPolicyName,
    selectedSeverityLevelName,
    isCommentEvent,
    isReviewClosed,
    isEscalated,
    isAckEvent,
    moveToNextSubjectRef,
    durationSelectorRef,
    messageTakedownDurationProps: isMessageAccountTakedown
      ? takedownDurationProps
      : undefined,
    takedownDurationProps,
    isPermanentAccountTakedown,
    actionTargets,
    submitButton,
    automatedEmailTemplate,
    communicationTemplates,
    theme,
    showAutomatedEmailComposer,
    showCantEmailError,
    recipientLanguages,
    emailContent,
    setEmailContent,
    emailSubjectField,
    onEmailTemplateSelect,
    submitAndGoNext,
    handleEmailSubmit,
    handlePolicySelect,
    handleSeverityLevelSelect,
    handleManualSeverityLevelSelect,
    targetServices,
    setTargetServices,
    selectedAgeAssuranceState,
    setSelectedAgeAssuranceState,
    showRecordAgeWarning,
    recordAgeWarningText,
    preferredSeverityLevelName,
  }
}

function useSubjectQuery(subject: string) {
  const labelerAgent = useLabelerAgent()

  return useQuery({
    // subject of the report
    queryKey: ['modActionSubject', subject],
    queryFn: () => fetchModActionSubject(labelerAgent, subject),
  })
}

function useSubjectStatusQuery(
  subject: string,
  report?: QuickActionProps['report'],
  enabled = true,
) {
  const labelerAgent = useLabelerAgent()
  const createSubjectFromId = useCreateSubjectFromId()
  return useQuery({
    // subject of the report
    queryKey: ['modSubjectStatus', { subject, reportEventId: report?.eventId }],
    enabled,
    queryFn: async () => {
      const isMessage = parseAtUri(subject)?.collection === CollectionId.Message
      const {
        data: { subjectStatuses },
      } = await labelerAgent.api.tools.ozone.moderation.queryStatuses({
        subject,
        includeMuted: true,
        limit: isMessage ? 100 : 1,
      })
      if (isMessage && subjectStatuses.length) {
        const { subject: ref } = await createSubjectFromId(subject, report)
        if (
          ref.$type !== 'chat.bsky.convo.defs#messageRef' ||
          !('messageId' in ref) ||
          !('convoId' in ref)
        )
          return null
        return findMessageStatus(subjectStatuses, {
          did: ref.did,
          convoId: ref.convoId,
          messageId: ref.messageId,
        })
      }
      return subjectStatuses.at(0) || null
    },
  })
}

function isMultiPress(ev: KeyboardEvent) {
  return ev.metaKey || ev.shiftKey || ev.ctrlKey || ev.altKey
}

function safeKeyHandler(handler: (_ev: KeyboardEvent) => void) {
  return (ev: KeyboardEvent) => {
    if (!takesKeyboardEvt(ev.target) && !isMultiPress(ev)) {
      handler(ev)
    }
  }
}
