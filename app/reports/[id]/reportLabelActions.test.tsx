import {
  Children,
  createElement,
  isValidElement,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Select } from '@/common/forms'
import { MOD_EVENTS } from '@/mod-event/constants'
import { CloseOtherReportsCheckbox } from '@/reports/report-closure/CloseOtherReportsCheckbox'
import {
  ACCOUNT_SUBJECT,
  RECORD_SUBJECT,
  parseReportClosureConfig,
  type ReportClosureConfig,
} from '@/setting/report-closure/reportClosureConfig'
import { getReportClosureReasons } from '@/setting/report-closure/reportClosureReasons'
import type { ToolsOzoneReportDefs } from '@atproto/api'
import type { QuickActionProps } from 'app/actions/ModActionPanel/useQuickAction'
import { ReportDetailLayout } from './page-content'

const legacySpam = 'com.atproto.moderation.defs#reasonSpam'
const spam = 'tools.ozone.report.defs#reasonMisleadingSpam'
const excludedReason = 'com.example.moderation.defs#reasonManualReview'
const otherExcludedReason = 'com.example.moderation.defs#reasonFollowUp'
const excludedReportTypes = [excludedReason, otherExcludedReason]
const reportClosureConfig: ReportClosureConfig = {
  version: 1,
  global: { 'no-actioned': { excludedReportTypes } },
  defaults: [
    {
      when: {
        event: { $type: MOD_EVENTS.TAKEDOWN, durationInHours: 0 },
        subject: { $type: ACCOUNT_SUBJECT },
        reportTypes: 'all',
      },
      actioned: { subjectTypes: ['account', 'record', 'message', 'conversation'] },
      'no-actioned': { includeAllOwned: true },
    },
  ],
}

type ClosureSelectProps = Pick<
  ComponentProps<'select'>,
  'aria-label' | 'children' | 'value'
>

const mocks = vi.hoisted(() => ({
  onSubmit: vi.fn(),
  closeReports: vi.fn(),
  permanentTakedown: false,
  applyToAccount: false,
  eventType: '',
  settings: null as ReportClosureConfig | null,
  reportClosure: undefined as ClosureSelectProps | undefined,
  checkbox: undefined as
    | ComponentProps<typeof CloseOtherReportsCheckbox>
    | undefined,
  wrappedSubmit: undefined as QuickActionProps['onSubmit'] | undefined,
  getEvent: vi.fn(),
}))

// Capture the closure controls without rendering the report previews.
vi.mock('@/common/video/TimestampContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/common/video/TimestampContext')>()),
  VideoTimestampProvider: ({ children }: { children: ReactNode }) => {
    const captureClosureControls = (nodes: ReactNode) => {
      Children.forEach(nodes, (node) => {
        if (!isValidElement<ClosureSelectProps>(node)) return
        if (node.type === CloseOtherReportsCheckbox) {
          mocks.checkbox = node.props as ComponentProps<
            typeof CloseOtherReportsCheckbox
          >
        } else if (
          node.type === Select &&
          node.props['aria-label'] === 'Report closure'
        ) {
          mocks.reportClosure = node.props
        } else {
          captureClosureControls(node.props.children)
        }
      })
    }
    captureClosureControls(children)
    return null
  },
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/shell/ConfigurationContext', () => ({
  useLabelerAgent: () => ({
    did: 'did:plc:labeler',
    tools: { ozone: { moderation: { getEvent: mocks.getEvent } } },
  }),
}))
vi.mock('@/reports/helpers/subject', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/reports/helpers/subject')>()),
  useCreateSubjectFromId: () => vi.fn(),
}))
vi.mock('@/reports/useReports', () => ({
  useReportArrowKeyNavigation: () => {},
  useReportAutoAdvance: () => {},
}))
vi.mock('components/reports/hooks', () => ({
  useCreateActivity: () => ({ mutateAsync: vi.fn() }),
  useCloseReports: () => ({ mutateAsync: mocks.closeReports }),
}))
vi.mock('@/setting/report-closure/useReportClosureSettings', () => ({
  useReportClosureSettings: () => ({
    data: mocks.settings,
    ...getReportClosureReasons(excludedReportTypes, [
      legacySpam,
      spam,
      excludedReason,
      otherExcludedReason,
    ]),
  }),
}))
vi.mock('app/actions/ModActionPanel/useQuickAction', () => ({
  useQuickAction: (props: QuickActionProps) => {
    mocks.wrappedSubmit = props.onSubmit
    return {
      submission: { isSubmitting: false, error: '' },
      currentLabels: [],
      allLabels: [],
      config: { did: 'did:plc:labeler' },
      modEventType: mocks.eventType,
      isLabelEvent: mocks.eventType === MOD_EVENTS.LABEL,
      isPermanentAccountTakedown: mocks.permanentTakedown,
      applyToAccount: mocks.applyToAccount,
      isAccountAction: mocks.applyToAccount,
      actionTargets: [
        {
          subjectType: mocks.applyToAccount ? ACCOUNT_SUBJECT : RECORD_SUBJECT,
          durationInHours:
            mocks.eventType !== MOD_EVENTS.TAKEDOWN
              ? undefined
              : mocks.applyToAccount && !mocks.permanentTakedown
                ? 24
                : 0,
        },
        ...(mocks.permanentTakedown && !mocks.applyToAccount
          ? [{ subjectType: ACCOUNT_SUBJECT, durationInHours: 0 }]
          : []),
      ],
    }
  },
}))

const uri = 'at://did:plc:alice/app.bsky.feed.post/example'
const subject = { $type: 'com.atproto.repo.strongRef', uri, cid: 'current' }
const event = (cid: string, create: string[], negate: string[]) => ({
  subject: { ...subject, cid },
  createdBy: 'did:plc:moderator',
  event: { $type: MOD_EVENTS.LABEL, createLabelVals: create, negateLabelVals: negate },
})

function capture(
  reportType: string,
  queueReportTypes?: string[],
  review: Partial<
    Pick<ToolsOzoneReportDefs.ReportView, 'status' | 'assignment' | 'subject'>
  > = {},
) {
  mocks.reportClosure = undefined
  renderToStaticMarkup(createElement(ReportDetailLayout, {
    report: {
      id: 42,
      status: 'open',
      reportType,
      queue: queueReportTypes && { reportTypes: queueReportTypes },
      eventId: 100,
      reportedBy: 'did:plc:reporter',
      subject: { type: 'record', subject: uri, status: { subject } },
      ...review,
    } as any,
    subject: review.subject?.subject ?? uri,
    setSubject: vi.fn(),
    onSubmit: mocks.onSubmit,
    onCancel: vi.fn(),
    viewers: [],
  }))
  return mocks.wrappedSubmit!
}

beforeEach(() => {
  mocks.onSubmit.mockReset().mockResolvedValue(123)
  mocks.closeReports.mockReset().mockResolvedValue({ closedCount: 0, reportIds: [] })
  mocks.permanentTakedown = false
  mocks.applyToAccount = false
  mocks.eventType = MOD_EVENTS.LABEL
  mocks.settings = null
  mocks.checkbox = undefined
  mocks.getEvent.mockReset().mockResolvedValue({ data: { subject: {} } })
})

describe('conversation report closure with an account takedown', () => {
  const conversationRef = {
    $type: 'chat.bsky.convo.defs#convoRef',
    did: 'did:plc:alice',
    convoId: 'example',
  }
  const conversation = {
    type: 'conversation',
    subject: `at://${conversationRef.did}/chat.bsky.convo/${conversationRef.convoId}`,
  }
  const takedown = {
    subject: { $type: ACCOUNT_SUBJECT, did: conversationRef.did },
    createdBy: 'did:plc:moderator',
    event: { $type: MOD_EVENTS.TAKEDOWN },
  }
  const scopes = () =>
    Children.map(mocks.reportClosure?.children, (option) =>
      isValidElement<{ value: string }>(option) ? option.props.value : null,
    )

  beforeEach(() => {
    mocks.eventType = MOD_EVENTS.TAKEDOWN
  })

  it('offers the standard account closure scopes and links the default selection', async () => {
    mocks.applyToAccount = true
    const submit = capture(spam, [spam], { subject: conversation })
    expect(scopes()).toEqual(['none', 'current', 'types', 'allOwned'])
    expect(mocks.reportClosure?.value).toBe('types')
    const temporary = {
      ...takedown,
      event: { ...takedown.event, durationInHours: 24 },
    }
    await submit(temporary)
    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...temporary,
      reportAction: { ids: [42], types: [spam], subjects: [conversationRef] },
    })
  })

  it('uses configured subject types by default and offers account-wide closure', async () => {
    mocks.applyToAccount = true
    mocks.permanentTakedown = true
    mocks.settings = reportClosureConfig
    const submit = capture(spam, undefined, { subject: conversation })
    expect(scopes()).toContain('allOwned')
    await submit(takedown)
    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      reportAction: {
        ids: [42],
        types: [spam],
        subjectTypes: ['account', 'record', 'message', 'conversation'],
      },
    })
  })

  it('offers subject-wide closure when the action targets the conversation', () => {
    capture(spam, undefined, { subject: conversation })
    expect(scopes()).toEqual(['current', 'all', 'types'])
  })

  it('resolves conversation appeals on the conversation', async () => {
    mocks.applyToAccount = true
    mocks.getEvent.mockResolvedValue({
      data: {
        subject: { ...conversationRef, $type: 'tools.ozone.moderation.defs#convoView' },
      },
    })
    const submit = capture('tools.ozone.report.defs#reasonAppeal', undefined, {
      subject: conversation,
    })
    await submit(takedown)
    expect(mocks.onSubmit).toHaveBeenNthCalledWith(1, takedown)
    expect(mocks.onSubmit).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        subject: conversationRef,
        event: expect.objectContaining({ $type: MOD_EVENTS.RESOLVE_APPEAL }),
      }),
    )
  })
})

describe('permanent account takedown report closure', () => {
  const accountSubject = {
    $type: 'com.atproto.admin.defs#repoRef',
    did: 'did:plc:alice',
  }
  const takedown = {
    createdBy: 'did:plc:moderator',
    event: { $type: MOD_EVENTS.TAKEDOWN },
  }

  beforeEach(() => {
    mocks.eventType = MOD_EVENTS.TAKEDOWN
    mocks.permanentTakedown = true
    mocks.settings = reportClosureConfig
  })

  it('uses the report’s exact reason and waits for the account action', async () => {
    const reason = legacySpam
    const submit = capture(reason)
    expect(mocks.checkbox).toMatchObject({
      checked: true,
      includeAllOwned: true,
    })
    await submit({ ...takedown, subject })
    expect(mocks.onSubmit).toHaveBeenCalledWith({ ...takedown, subject })
    expect(mocks.closeReports).not.toHaveBeenCalled()

    await submit({ ...takedown, subject: accountSubject })
    expect(mocks.onSubmit).toHaveBeenLastCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: {
        ids: [42],
        types: [reason],
        subjectTypes: ['account', 'record', 'message', 'conversation'],
      },
    })
    expect(mocks.closeReports).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: accountSubject.did,
        includeAllOwned: true,
        excludedReportTypes: [reason, ...excludedReportTypes],
        reportTypes: expect.arrayContaining([spam]),
      }),
    )
    expect(mocks.closeReports.mock.calls[0][0].reportTypes).not.toContain(reason)
  })

  it('links the current exact reason even when it is excluded from No action', async () => {
    const reason = excludedReason
    const submit = capture(reason)
    await submit({ ...takedown, subject: accountSubject })
    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: {
        ids: [42],
        types: [reason],
        subjectTypes: ['account', 'record', 'message', 'conversation'],
      },
    })
    expect(mocks.closeReports.mock.calls[0][0].reportTypes).not.toContain(reason)
    expect(mocks.closeReports.mock.calls[0][0].reportTypes).not.toContain(
      otherExcludedReason,
    )
  })

  it('actions all preselected reasons and excludes them from No action', async () => {
    const [rule] = reportClosureConfig.defaults
    const actionedTypes = [legacySpam, excludedReason]
    const subjectTypes = ['account', 'record']
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        { ...rule, actioned: { subjectTypes, types: actionedTypes } },
      ],
    })

    const submit = capture(excludedReason)
    await submit({ ...takedown, subject: accountSubject })

    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: { ids: [42], types: actionedTypes, subjectTypes },
    })
    expect(mocks.closeReports).toHaveBeenCalledWith({
      subject: accountSubject.did,
      includeAllOwned: true,
      reportTypes: [spam],
      excludedReportTypes: [...actionedTypes, otherExcludedReason],
    })
  })

  it.each([
    {
      status: 'escalated',
      assignment: undefined,
      ids: [42],
    },
    {
      status: 'assigned',
      assignment: {
        did: 'did:plc:othermoderator',
        assignedAt: '2026-01-01T00:00:00.000Z',
      },
      ids: [42],
    },
    {
      status: 'closed',
      assignment: undefined,
      ids: undefined,
    },
  ])('sends the expected explicit ID for a $status current report', async ({
    status,
    assignment,
    ids,
  }) => {
    const submit = capture(excludedReason, undefined, { status, assignment })
    await submit({ ...takedown, subject: accountSubject })

    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: {
        ids,
        types: [excludedReason],
        subjectTypes: ['account', 'record', 'message', 'conversation'],
      },
    })
  })

  it.each([
    {
      selectedReason: excludedReason,
      bulkTypes: [excludedReason],
    },
    {
      selectedReason: 'com.example.moderation.defs#reasonUnadvertised',
      bulkTypes: undefined,
    },
  ])('links the eligible current report regardless of bulk reason $selectedReason', async ({
    selectedReason,
    bulkTypes,
  }) => {
    mocks.settings = {
      ...reportClosureConfig,
      defaults: [
        {
          when: reportClosureConfig.defaults[0].when,
          actioned: { types: [selectedReason], subjectTypes: ['record'] },
        },
      ],
    }
    const submit = capture(otherExcludedReason)
    await submit({ ...takedown, subject: accountSubject })

    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: {
        ids: [42],
        types: bulkTypes,
        subjectTypes: ['record'],
      },
    })
  })

  it('uses the current queue’s types and legacy scope without a matching default', async () => {
    mocks.applyToAccount = true
    mocks.settings = null
    const queueTypes = [
      'tools.ozone.report.defs#reasonMisleadingSpam',
      'tools.ozone.report.defs#reasonMisleadingBot',
    ]
    const submit = capture(queueTypes[0], queueTypes)
    expect(mocks.checkbox).toBeUndefined()
    await submit({ ...takedown, subject: accountSubject })
    expect(mocks.onSubmit).toHaveBeenCalledOnce()
    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: { ids: [42], types: queueTypes, subjects: [subject] },
    })
    expect(mocks.closeReports).not.toHaveBeenCalled()
  })

  it('keeps the actioned queue defaults when only No action is configured', async () => {
    mocks.applyToAccount = true
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        {
          when: reportClosureConfig.defaults[0].when,
          'no-actioned': { includeAllOwned: true },
        },
      ],
    })
    const queueTypes = [excludedReason, otherExcludedReason]
    const submit = capture(queueTypes[0], queueTypes)
    expect(mocks.checkbox).toMatchObject({
      checked: true,
      includeAllOwned: true,
    })
    await submit({ ...takedown, subject: accountSubject })

    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: { ids: [42], types: queueTypes, subjects: [subject] },
    })
    expect(mocks.closeReports).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: accountSubject.did,
        includeAllOwned: true,
      }),
    )
  })

  it.each([
    { scope: 'implicit account-only', subjectTypes: undefined },
    { scope: 'explicit account-only', subjectTypes: ['account'] },
  ])('links the current record with $scope bulk actioning', async ({ subjectTypes }) => {
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        {
          when: reportClosureConfig.defaults[0].when,
          actioned: subjectTypes ? { subjectTypes } : {},
        },
      ],
    })
    const submit = capture(excludedReason)
    await submit({ ...takedown, subject })
    expect(mocks.onSubmit).toHaveBeenCalledWith({ ...takedown, subject })
    await submit({ ...takedown, subject: accountSubject })

    expect(mocks.onSubmit).toHaveBeenLastCalledWith({
      ...takedown,
      subject: accountSubject,
      reportAction: {
        ids: [42],
        types: [excludedReason],
        subjectTypes: subjectTypes ?? [],
      },
    })
    expect(mocks.closeReports).not.toHaveBeenCalled()
  })

  it('hides the checkbox for a matching actioned-only rule', async () => {
    mocks.settings = {
      ...reportClosureConfig,
      defaults: [
        {
          when: reportClosureConfig.defaults[0].when,
          actioned: { types: [legacySpam] },
        },
      ],
    }
    const submit = capture(legacySpam)
    expect(mocks.checkbox).toBeUndefined()
    await submit({ ...takedown, subject: accountSubject })
    expect(mocks.closeReports).not.toHaveBeenCalled()
  })

  it('uses the subject scope when a content rule precedes the account rule', async () => {
    mocks.settings = {
      ...reportClosureConfig,
      defaults: [
        {
          when: {
            event: { $type: MOD_EVENTS.TAKEDOWN },
            subject: { $type: RECORD_SUBJECT },
            reportTypes: 'all',
          },
          'no-actioned': { reportTypes: [spam] },
        },
        ...reportClosureConfig.defaults,
      ],
    }
    const submit = capture(legacySpam)
    expect(mocks.checkbox).toMatchObject({
      checked: true,
      disabled: false,
      includeAllOwned: false,
    })
    await submit({ ...takedown, subject })
    await submit({ ...takedown, subject: accountSubject })
    expect(mocks.closeReports).toHaveBeenCalledOnce()
    expect(mocks.closeReports).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: uri,
        includeAllOwned: false,
        reportTypes: [spam],
      }),
    )
  })
})

describe('subject takedown report closure', () => {
  beforeEach(() => {
    mocks.eventType = MOD_EVENTS.TAKEDOWN
  })

  it('actions the current reason and closes other eligible reasons on the record', async () => {
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        ...reportClosureConfig.defaults,
        {
          when: {
            event: { $type: MOD_EVENTS.TAKEDOWN },
            subject: { $type: RECORD_SUBJECT },
            reportTypes: 'all',
          },
          actioned: {},
          'no-actioned': {},
        },
      ],
    })
    const submit = capture(legacySpam, [legacySpam, spam, excludedReason])
    const takedown = {
      subject,
      createdBy: 'did:plc:moderator',
      event: { $type: MOD_EVENTS.TAKEDOWN },
    }
    expect(mocks.checkbox).toMatchObject({
      checked: true,
      disabled: false,
      includeAllOwned: false,
    })
    await submit(takedown)
    expect(mocks.onSubmit).toHaveBeenCalledWith({
      ...takedown,
      reportAction: { ids: [42], types: [legacySpam] },
    })
    expect(mocks.closeReports).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: uri,
        includeAllOwned: false,
        reportTypes: [spam],
        excludedReportTypes: [legacySpam, ...excludedReportTypes],
      }),
    )
  })

  it('hides the checkbox when the configured rule does not match the subject', async () => {
    mocks.settings = reportClosureConfig
    const submit = capture(legacySpam)
    expect(mocks.checkbox).toBeUndefined()
    await submit({
      subject,
      createdBy: 'did:plc:moderator',
      event: { $type: MOD_EVENTS.TAKEDOWN },
    })
    expect(mocks.onSubmit).toHaveBeenCalledOnce()
    expect(mocks.closeReports).not.toHaveBeenCalled()
  })

  it('closes only eligible account reports for a matching temporary account takedown', async () => {
    mocks.applyToAccount = true
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        {
          when: {
            event: { $type: MOD_EVENTS.TAKEDOWN, durationInHours: 24 },
            subject: { $type: ACCOUNT_SUBJECT },
            reportTypes: [legacySpam],
          },
          'no-actioned': { reportTypes: [spam, excludedReason] },
        },
      ],
    })
    const submit = capture(legacySpam)
    expect(mocks.checkbox).toMatchObject({
      checked: true,
      disabled: false,
      includeAllOwned: false,
      isAccount: true,
    })
    await submit({
      subject: { $type: ACCOUNT_SUBJECT, did: 'did:plc:alice' },
      createdBy: 'did:plc:moderator',
      event: { $type: MOD_EVENTS.TAKEDOWN, durationInHours: 24 },
    })
    expect(mocks.onSubmit.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.closeReports.mock.invocationCallOrder[0],
    )
    expect(mocks.closeReports).toHaveBeenCalledOnce()
    expect(mocks.closeReports).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'did:plc:alice',
        includeAllOwned: false,
        reportTypes: [spam],
      }),
    )
  })
})

describe('report label actions', () => {
  it('closes other eligible subject reports after the final label event when configured', async () => {
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        {
          when: {
            event: { $type: MOD_EVENTS.LABEL },
            subject: { $type: RECORD_SUBJECT },
            reportTypes: [legacySpam],
          },
          'no-actioned': { reportTypes: [spam, excludedReason] },
        },
      ],
    })
    const submit = capture(legacySpam)
    expect(mocks.checkbox).toMatchObject({
      checked: true,
      disabled: false,
      includeAllOwned: false,
    })
    await submit(event('old', [], ['porn']), { supplementalLabelEvent: true })
    expect(mocks.closeReports).not.toHaveBeenCalled()
    await submit(event('current', ['sexual'], []))
    expect(mocks.onSubmit.mock.invocationCallOrder[1]).toBeLessThan(
      mocks.closeReports.mock.invocationCallOrder[0],
    )
    expect(mocks.closeReports).toHaveBeenCalledOnce()
    expect(mocks.closeReports).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: uri,
        includeAllOwned: false,
        reportTypes: [spam],
      }),
    )
  })

  it.each([
    { reportType: legacySpam, types: undefined },
    {
      reportType: 'com.atproto.moderation.defs#reasonAppeal',
      types: ['com.atproto.moderation.defs#reasonAppeal'],
    },
  ])('sends report closure only on the final label event for $reportType', async ({ reportType, types }) => {
    const submit = capture(reportType)
    expect(mocks.checkbox).toBeUndefined()
    const oldCid = event('old', [], ['porn'])
    const currentCid = event('current', ['sexual'], [])
    await submit(oldCid, { supplementalLabelEvent: true })
    expect(mocks.onSubmit).toHaveBeenCalledTimes(1)
    expect(mocks.onSubmit.mock.calls[0][0]).toEqual(oldCid)
    await submit(currentCid)
    expect(mocks.onSubmit.mock.calls[1][0]).toEqual({
      ...currentCid,
      reportAction: types ? { ids: [42], types } : { ids: [42] },
    })
    if (types) {
      expect(mocks.onSubmit.mock.calls[2][0]).toMatchObject({
        subject,
        event: { $type: MOD_EVENTS.RESOLVE_APPEAL },
      })
    } else {
      expect(mocks.onSubmit).toHaveBeenCalledTimes(2)
    }
    expect(mocks.closeReports).not.toHaveBeenCalled()
  })
})

it.each([MOD_EVENTS.LABEL, MOD_EVENTS.REVERSE_TAKEDOWN])(
  'targets the current appeal ID and reason when applying %s to the account',
  async (eventType) => {
    mocks.eventType = eventType
    mocks.applyToAccount = true
    const appeal = 'tools.ozone.report.defs#reasonAppeal'
    mocks.settings = parseReportClosureConfig({
      ...reportClosureConfig,
      defaults: [
        {
          when: {
            event: { $type: eventType },
            subject: { $type: ACCOUNT_SUBJECT },
            reportTypes: [appeal],
          },
          actioned: { types: [spam] },
          'no-actioned': {},
        },
      ],
    })
    const submit = capture(appeal, [
      appeal,
      'com.example.moderation.defs#reasonOther',
    ])
    expect(mocks.checkbox).toBeUndefined()
    const input = {
      subject,
      createdBy: 'did:plc:moderator',
      event: { $type: eventType },
    }
    await submit(input)
    expect(mocks.onSubmit).toHaveBeenNthCalledWith(1, {
      ...input,
      subject: { $type: ACCOUNT_SUBJECT, did: 'did:plc:alice' },
      reportAction: { ids: [42], types: [appeal] },
    })
    expect(mocks.onSubmit).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        subject,
        event: expect.objectContaining({ $type: MOD_EVENTS.RESOLVE_APPEAL }),
      }),
    )
    expect(mocks.closeReports).not.toHaveBeenCalled()
  },
)

it('resolves the current appeal once when a record reversal cascades to the account', async () => {
  mocks.eventType = MOD_EVENTS.REVERSE_TAKEDOWN
  const appeal = 'tools.ozone.report.defs#reasonAppeal'
  mocks.settings = parseReportClosureConfig({
    ...reportClosureConfig,
    defaults: [
      {
        when: {
          event: { $type: MOD_EVENTS.REVERSE_TAKEDOWN },
          subject: { $type: RECORD_SUBJECT },
          reportTypes: [appeal],
        },
        'no-actioned': {},
      },
    ],
  })
  const submit = capture(appeal)
  expect(mocks.checkbox).toBeUndefined()
  const input = {
    subject,
    createdBy: 'did:plc:moderator',
    event: { $type: MOD_EVENTS.REVERSE_TAKEDOWN },
  }
  await submit(input)
  const accountReversal = {
    ...input,
    subject: { $type: ACCOUNT_SUBJECT, did: 'did:plc:alice' },
  }
  await submit(accountReversal)
  expect(mocks.onSubmit).toHaveBeenCalledTimes(3)
  expect(mocks.onSubmit).toHaveBeenNthCalledWith(1, {
    ...input,
    reportAction: { ids: [42], types: [appeal] },
  })
  expect(mocks.onSubmit).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      subject,
      event: expect.objectContaining({ $type: MOD_EVENTS.RESOLVE_APPEAL }),
    }),
  )
  expect(mocks.onSubmit).toHaveBeenNthCalledWith(3, accountReversal)
  expect(mocks.closeReports).not.toHaveBeenCalled()
})
