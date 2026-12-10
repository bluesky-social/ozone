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

type ClosureDefault = {
  when: {
    event: { $type: string; durationInHours?: number }
    subject: { $type: (typeof subjectTypes)[number] }
    reportTypes?: 'all' | string[]
    policies?: string[]
  }
  actioned?: Pick<
    ToolsOzoneModerationEmitEvent.ReportAction,
    'types' | 'subjectTypes'
  >
  'no-actioned'?: Pick<
    ToolsOzoneReportCloseReports.InputSchema,
    'includeAllOwned' | 'reportTypes'
  >
}

export type ReportClosureConfig = {
  version: 1
  excludedReportTypes: readonly string[]
  defaults: ClosureDefault[]
}

export const DEFAULT_REPORT_CLOSURE_CONFIG: ReportClosureConfig = {
  version: 1,
  excludedReportTypes: [],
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
export const REPORT_CLOSURE_SCHEMA = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'Ozone report closure settings',
  ...object(
    {
      version: { const: 1 },
      excludedReportTypes: reportTypes,
      defaults: {
        type: 'array',
        items: object(
          {
            when: object(
              {
                event: object(
                  {
                    $type: { const: MOD_EVENTS.TAKEDOWN },
                    durationInHours: { type: 'integer', minimum: 0 },
                  },
                  ['$type'],
                ),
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
            actioned: object({
              types: { ...reportTypes, minItems: 1, maxItems: 1 },
              subjectTypes: {
                type: 'array',
                items: {
                  enum: ['account', 'record', 'message', 'conversation'],
                },
                uniqueItems: true,
              },
            }),
            'no-actioned': object({
              includeAllOwned: { type: 'boolean' },
              reportTypes: { ...reportTypes, minItems: 1 },
            }),
          },
          ['when'],
        ),
      },
    },
    ['version', 'excludedReportTypes', 'defaults'],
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

export function parseReportClosureConfig(value: unknown): ReportClosureConfig {
  const normalized =
    value &&
    typeof value === 'object' &&
    'defaults' in value &&
    Array.isArray(value.defaults)
      ? { ...value, defaults: value.defaults.map(normalizeDefault) }
      : value
  if (!validate(normalized)) {
    throw new Error(ajv.errorsText(validate.errors))
  }
  const settings = normalized as ReportClosureConfig
  parseReportClosureExclusions(settings.excludedReportTypes)
  const seen = new Set<string>()
  for (const rule of settings.defaults) {
    const { event, subject, reportTypes, policies } = rule.when
    if (Array.isArray(reportTypes)) parseReportClosureExclusions(reportTypes)
    if (rule.actioned?.types) parseReportClosureExclusions(rule.actioned.types)
    if (rule['no-actioned']?.reportTypes) {
      parseReportClosureExclusions(rule['no-actioned'].reportTypes)
    }
    if (policies?.some((policy) => policy !== nameToKey(policy))) {
      throw new Error('Use Ozone policy keys in when.policies.')
    }
    if (
      (rule.actioned?.subjectTypes?.length ||
        rule['no-actioned']?.includeAllOwned) &&
      (subject.$type !== ACCOUNT_SUBJECT || event.durationInHours !== 0)
    ) {
      throw new Error(
        'Account-wide report closure requires a permanent account takedown.',
      )
    }
    if (!rule.actioned && !rule['no-actioned']) {
      throw new Error('Each default needs actioned or no-actioned.')
    }
    if (reportTypes === undefined) continue
    const reasons = reportTypes === 'all' ? [reportTypes] : reportTypes
    for (const policy of policies ?? [null]) {
      for (const reason of reasons) {
        const key = JSON.stringify([
          event.$type,
          event.durationInHours,
          subject.$type,
          reason,
          policy,
        ])
        if (seen.has(key)) {
          throw new Error('Each report closure match must be unique.')
        }
        seen.add(key)
      }
    }
  }
  return settings
}

export function findReportClosureDefault(
  settings: ReportClosureConfig | null | undefined,
  eventType: string,
  subjectType: string,
  durationInHours: number,
  reportType?: string,
  policyName?: string,
): ClosureDefault | undefined {
  let best: ClosureDefault | undefined
  let bestScore = -1
  const policyKey = policyName && nameToKey(policyName)
  for (const rule of settings?.defaults ?? []) {
    const { event, subject, reportTypes, policies } = rule.when
    if (
      event.$type !== eventType ||
      subject.$type !== subjectType ||
      (event.durationInHours !== undefined &&
        event.durationInHours !== durationInHours) ||
      (reportTypes !== 'all' &&
        (!reportType || !reportTypes?.includes(reportType))) ||
      (policies && (!policyKey || !policies.includes(policyKey)))
    ) {
      continue
    }
    const score =
      (policies ? 4 : 0) +
      (reportTypes === 'all' ? 0 : 2) +
      (event.durationInHours === undefined ? 0 : 1)
    if (score > bestScore) {
      best = rule
      bestScore = score
    }
  }
  return best
}
