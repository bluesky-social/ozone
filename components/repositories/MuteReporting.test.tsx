import type { ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ToolsOzoneModerationEmitEvent } from '@atproto/api'
import type { ConfirmationModalProps } from '@/common/modals/confirmation'
import { MOD_EVENTS } from '@/mod-event/constants'
import { ActionDurationSelector } from '@/reports/ModerationForm/ActionDurationSelector'
import { MuteReporting } from './MuteReporting'

const state = vi.hoisted(() => ({
  duration: undefined as number | undefined,
  modal: undefined as ConfirmationModalProps | undefined,
  emitEvent: vi.fn().mockResolvedValue({ success: true }),
  invalidateQueries: vi.fn(),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: (initial: unknown) =>
      actual.useState(initial === undefined ? state.duration : initial),
  }
})
vi.mock('@tanstack/react-query', () => ({
  useMutation: (mutateAsync: (params: unknown) => Promise<unknown>) => ({
    mutateAsync,
    isLoading: false,
    isError: false,
  }),
  useQueryClient: () => ({ invalidateQueries: state.invalidateQueries }),
}))
vi.mock('@/shell/ConfigurationContext', () => ({
  useLabelerAgent: () => ({
    assertDid: 'did:plc:moderator',
    api: { tools: { ozone: { moderation: { emitEvent: state.emitEvent } } } },
  }),
}))
vi.mock('@/mod-event/helpers/emitEvent', () => ({
  ActionPanelNames: { QuickAction: 'quick-action' },
  hydrateModToolInfo: (input: ToolsOzoneModerationEmitEvent.InputSchema) => input,
}))
vi.mock('@/common/modals/confirmation', () => ({
  ConfirmationModal: (props: ConfirmationModalProps) => {
    state.modal = props
    return <div>{props.children}</div>
  },
}))
vi.mock('@/common/forms', () => ({
  FormLabel: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
  Textarea: (props: ComponentProps<'textarea'>) => <textarea {...props} />,
  Select: (props: ComponentProps<'select'>) => <select {...props} />,
}))

function render(isReportingMuted = false) {
  return renderToStaticMarkup(
    <MuteReporting
      isOpen
      setIsOpen={vi.fn()}
      did="did:plc:reporter"
      isReportingMuted={isReportingMuted}
    />,
  )
}

beforeEach(() => {
  state.duration = undefined
  state.modal = undefined
  vi.clearAllMocks()
})

describe('reporter mute duration', () => {
  it('offers permanent and timed reporter mutes', () => {
    const markup = render()
    expect(markup).toContain('<option value="0">Permanent</option>')
    expect(markup).toContain('<option value="6">6 Hrs</option>')
    expect(markup).toContain('<option value="2160">90 Days</option>')
  })

  it('requires an explicit duration selection', () => {
    render()
    expect(state.modal?.confirmButtonDisabled).toBe(true)
    state.modal!.onConfirm()
    expect(state.emitEvent).not.toHaveBeenCalled()
  })

  it.each([0, 24])('submits a %i-hour reporter mute', (duration) => {
    state.duration = duration
    render()
    expect(state.modal?.confirmButtonDisabled).toBe(false)
    state.modal!.onConfirm()
    expect(state.emitEvent).toHaveBeenCalledWith({
      event: {
        $type: MOD_EVENTS.MUTE_REPORTER,
        comment: '',
        durationInHours: duration,
      },
      subject: {
        $type: 'com.atproto.admin.defs#repoRef',
        did: 'did:plc:reporter',
      },
      createdBy: 'did:plc:moderator',
    })
  })

  it('can unmute a reporter without selecting a duration', () => {
    const markup = render(true)
    expect(markup).not.toContain('<select')
    expect(state.modal?.confirmButtonDisabled).toBe(false)
    state.modal!.onConfirm()
    expect(state.emitEvent.mock.calls[0][0].event).toEqual({
      $type: MOD_EVENTS.UNMUTE_REPORTER,
      comment: '',
    })
  })

  it('keeps subject mutes limited to timed durations', () => {
    const markup = renderToStaticMarkup(
      <ActionDurationSelector action={MOD_EVENTS.MUTE} showPermanent />,
    )
    expect(markup).not.toContain('Permanent')
    expect(markup).toContain('<option value="24">1 Day</option>')
  })
})
