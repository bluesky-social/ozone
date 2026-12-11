import Ajv from 'ajv'
import type {
  ToolsOzoneModerationEmitEvent,
  ToolsOzoneReportCloseReports,
} from '@atproto/api'
import { MOD_EVENTS } from '@/mod-event/constants'
import { nameToKey } from '@/setting/policy/utils'
import { parseReportClosureExclusions } from './reportClosureReasons'

export const ACCOUNT_SUBJECT = 'com.atproto.admin.defs#repoRef'
export const RECORD_SUBJECT = 'com.atproto.repo.strongRef'
export const MESSAGE_SUBJECT = 'chat.bsky.convo.defs#messageRef'
export const CONVERSATION_SUBJECT = 'chat.bsky.convo.defs#convoRef'

const subjectTypes = [
  ACCOUNT_SUBJECT,
  RECORD_SUBJECT,
  MESSAGE_SUBJECT,
  CONVERSATION_SUBJECT,
] as const

export type NoActionOptions = Pick<
  ToolsOzoneReportCloseReports.InputSchema,
  'includeAllOwned' | 'reportTypes' | 'excludedReportTypes'
>

type ClosureOptions = {
  actioned?: Pick<
    ToolsOzoneModerationEmitEvent.ReportAction,
    'types' | 'subjectTypes'
  >
  'no-actioned'?: NoActionOptions
}

type ClosureDefault = ClosureOptions & {
  when: {
    event: { $type: string; durationInHours?: number }
    subject: { $type: (typeof subjectTypes)[number] }
    reportTypes?: 'all' | string[]
    policies?: string[]
  }
}

export type ReportClosureConfig = {
  version: 1
  global: ClosureOptions
  defaults: ClosureDefault[]
}

export const DEFAULT_REPORT_CLOSURE_CONFIG: ReportClosureConfig = {
  version: 1,
  global: { 'no-actioned': { excludedReportTypes: [] } },
  defaults: [],
}

const object = (
  properties: Record<string, unknown>,
  required: string[] = [],
) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const reportTypes = {
  type: 'array',
  items: { type: 'string' },
  uniqueItems: true,
}
const closureOptions = {
  actioned: object({
    types: { ...reportTypes, minItems: 1, maxItems: 1 },
    subjectTypes: {
      type: 'array',
      items: { enum: ['account', 'record', 'message', 'conversation'] },
      uniqueItems: true,
    },
  }),
  'no-actioned': object({
    includeAllOwned: { type: 'boolean' },
    reportTypes: { ...reportTypes, minItems: 1 },
    excludedReportTypes: reportTypes,
  }),
}
export const REPORT_CLOSURE_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'Ozone report closure settings',
  ...object(
    {
      version: { const: 1 },
      global: object(closureOptions),
      defaults: {
        type: 'array',
        items: object(
          {
            when: object(
              {
                event: {
                  oneOf: [
                    object(
                      {
                        $type: { const: MOD_EVENTS.TAKEDOWN },
                        durationInHours: { type: 'integer', minimum: 0 },
                      },
                      ['$type'],
                    ),
                    object(
                      {
                        $type: {
                          enum: [MOD_EVENTS.LABEL, MOD_EVENTS.REVERSE_TAKEDOWN],
                        },
                      },
                      ['$type'],
                    ),
                  ],
                },
                subject: object({ $type: { enum: subjectTypes } }, ['$type']),
                reportTypes: {
                  oneOf: [{ const: 'all' }, { ...reportTypes, minItems: 1 }],
                },
                policies: {
                  type: 'array',
                  items: { type: 'string', minLength: 1 },
                  uniqueItems: true,
                  minItems: 1,
                },
              },
              ['event', 'subject'],
            ),
            ...closureOptions,
          },
          ['when'],
        ),
      },
    },
    ['version', 'global', 'defaults'],
  ),
}
const ajv = new Ajv({ allErrors: true, jsonPointers: true })
const validate = ajv.compile(REPORT_CLOSURE_SCHEMA)

function normalizeDefault(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const rule: Record<string, unknown> = { ...value }
  const legacyKeys = [
    ['reportAction', 'actioned'],
    ['closeReports', 'no-actioned'],
  ]
  for (const [oldKey, newKey] of legacyKeys) {
    if (Object.hasOwn(rule, oldKey) && !Object.hasOwn(rule, newKey)) {
      rule[newKey] = rule[oldKey]
      delete rule[oldKey]
    }
  }
  return rule
}

function normalizeConfig(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const config: Record<string, unknown> = { ...value }
  if (
    !Object.hasOwn(config, 'global') &&
    Object.hasOwn(config, 'excludedReportTypes')
  ) {
    config.global = {
      'no-actioned': { excludedReportTypes: config.excludedReportTypes },
    }
    delete config.excludedReportTypes
  }
  if (Array.isArray(config.defaults)) {
    config.defaults = config.defaults.map(normalizeDefault)
  }
  return config
}

function validateClosureOptions(options: ClosureOptions) {
  for (const reasons of [
    options.actioned?.types,
    options['no-actioned']?.reportTypes,
    options['no-actioned']?.excludedReportTypes,
  ]) {
    if (reasons) parseReportClosureExclusions(reasons)
  }
}

function withGlobalOptions(
  global: ClosureOptions,
  rule: ClosureDefault,
): ClosureDefault {
  const globalNoAction = global['no-actioned']
  const noAction = rule['no-actioned']
  const excludedReportTypes = [
    ...(globalNoAction?.excludedReportTypes ?? []),
    ...(noAction?.excludedReportTypes ?? []),
  ]
  return {
    ...rule,
    ...(rule.actioned && { actioned: { ...global.actioned, ...rule.actioned } }),
    ...(noAction && {
      'no-actioned': {
        ...globalNoAction,
        ...noAction,
        ...(excludedReportTypes.length > 0 && {
          excludedReportTypes: Array.from(new Set(excludedReportTypes)),
        }),
      },
    }),
  }
}

export function parseReportClosureConfig(value: unknown): ReportClosureConfig {
  const normalized = normalizeConfig(value)
  if (!validate(normalized)) {
    throw new Error(ajv.errorsText(validate.errors))
  }
  const settings = normalized as ReportClosureConfig
  validateClosureOptions(settings.global)
  for (const rule of settings.defaults) {
    const { event, subject, reportTypes, policies } = rule.when
    if (Array.isArray(reportTypes)) parseReportClosureExclusions(reportTypes)
    validateClosureOptions(rule)
    const resolved = withGlobalOptions(settings.global, rule)
    if (policies?.some((policy) => policy !== nameToKey(policy))) {
      throw new Error('Use Ozone policy keys in when.policies.')
    }
    if (
      (resolved.actioned?.subjectTypes?.length ||
        resolved['no-actioned']?.includeAllOwned) &&
      (event.$type !== MOD_EVENTS.TAKEDOWN ||
        subject.$type !== ACCOUNT_SUBJECT ||
        event.durationInHours !== 0)
    ) {
      throw new Error(
        'Account-wide report closure requires a permanent account takedown.',
      )
    }
    if (!rule.actioned && !rule['no-actioned']) {
      throw new Error('Each default needs actioned or no-actioned.')
    }
  }
  return settings
}

export function findReportClosureDefault(
  settings: ReportClosureConfig | null | undefined,
  eventType: string,
  targets: readonly { subjectType: string; durationInHours?: number }[],
  reportType?: string,
  policyName?: string,
): ClosureDefault | undefined {
  if (!settings) return undefined
  const policyKey = policyName && nameToKey(policyName)
  const rule = settings.defaults.find((rule) => {
    const { event, subject, reportTypes, policies } = rule.when
    return (
      event.$type === eventType &&
      targets.some(
        (target) =>
          target.subjectType === subject.$type &&
          (event.durationInHours === undefined ||
            event.durationInHours === target.durationInHours),
      ) &&
      (reportTypes === 'all' ||
        (!!reportType && reportTypes?.includes(reportType))) &&
      (!policies || (!!policyKey && policies.includes(policyKey)))
    )
  })
  return rule ? withGlobalOptions(settings.global, rule) : undefined
}
