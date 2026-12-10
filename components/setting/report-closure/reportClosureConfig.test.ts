import { describe, expect, it } from 'vitest'
import { MOD_EVENTS } from '@/mod-event/constants'
import {
  ACCOUNT_SUBJECT,
  DEFAULT_REPORT_CLOSURE_CONFIG,
  RECORD_SUBJECT,
  findReportClosureDefault,
  parseReportClosureConfig,
} from './reportClosureConfig'
import { getReportClosureReasons } from './reportClosureReasons'

const spam = 'tools.ozone.report.defs#reasonMisleadingSpam'
const other = 'tools.ozone.report.defs#reasonOther'
const fallback = {
  when: {
    event: { $type: MOD_EVENTS.TAKEDOWN },
    subject: { $type: ACCOUNT_SUBJECT },
    reportTypes: 'all',
  },
  'no-actioned': { includeAllOwned: false },
}
const exact = {
  when: {
    event: { $type: MOD_EVENTS.TAKEDOWN, durationInHours: 0 },
    subject: { $type: ACCOUNT_SUBJECT },
    reportTypes: [spam],
  },
  actioned: { subjectTypes: ['account', 'record'] },
}
const config = (defaults: unknown[]) => ({
  version: 1,
  excludedReportTypes: [],
  defaults,
})

describe('report closure defaults', () => {
  it('starts with no configured exclusions and leaves appeals for explicit review', () => {
    expect(DEFAULT_REPORT_CLOSURE_CONFIG).toEqual(config([]))
    expect(getReportClosureReasons().excludedReasons).toEqual([
      'tools.ozone.report.defs#reasonAppeal',
      'com.atproto.moderation.defs#reasonAppeal',
    ])
  })

  it('requires an explicit selector even when no report reason is selected', () => {
    const inactive = {
      ...fallback,
      when: {
        event: fallback.when.event,
        subject: fallback.when.subject,
      },
    }
    const settings = parseReportClosureConfig(config([inactive]))
    const find = (reason?: string) =>
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        ACCOUNT_SUBJECT,
        0,
        reason,
      )

    expect(find()).toBeUndefined()
    expect(find(spam)).toBeUndefined()
  })

  it('prefers exact reason and action matches while preserving API field names', () => {
    const settings = parseReportClosureConfig(config([fallback, exact]))
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        ACCOUNT_SUBJECT,
        0,
        spam,
      ),
    ).toEqual(exact)
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        ACCOUNT_SUBJECT,
        24,
        spam,
      ),
    ).toEqual(fallback)
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        ACCOUNT_SUBJECT,
        0,
        other,
      ),
    ).toEqual(fallback)
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        RECORD_SUBJECT,
        0,
        spam,
      ),
    ).toBeUndefined()
  })

  it('matches any configured policy key and combines it with the report reason', () => {
    const policyDefault = {
      ...fallback,
      when: { ...fallback.when, policies: ['account-authenticity', 'spam'] },
      actioned: { types: [spam] },
    }
    const exactPolicyDefault = {
      ...exact,
      when: { ...exact.when, policies: ['account-authenticity'] },
    }
    const settings = parseReportClosureConfig(
      config([fallback, exact, policyDefault, exactPolicyDefault]),
    )
    const find = (reason?: string, policy?: string) =>
      findReportClosureDefault(settings, MOD_EVENTS.TAKEDOWN, ACCOUNT_SUBJECT, 0, reason, policy)

    expect(find(undefined, 'Account Authenticity')).toEqual(policyDefault)
    expect(find(undefined, 'Spam')).toEqual(policyDefault)
    expect(find(spam, 'Account Authenticity')).toEqual(exactPolicyDefault)
    expect(find(spam, 'Another policy')).toEqual(exact)
    expect(find(undefined, 'Another policy')).toEqual(fallback)
    expect(find()).toEqual(fallback)
    expect(() => parseReportClosureConfig(config([policyDefault, {
      ...policyDefault,
      when: { ...policyDefault.when, policies: ['spam'] },
    }]))).toThrow('must be unique')
  })

  it('rejects invalid selectors and multiple preselected Actioned reasons', () => {
    for (const reportTypes of [[], '*', ['all']]) {
      expect(() =>
        parseReportClosureConfig(
          config([{ ...fallback, when: { ...fallback.when, reportTypes } }]),
        ),
      ).toThrow()
    }
    expect(() => parseReportClosureConfig(config([
      { ...exact, 'no-actioned': { reportTypes: [] } },
    ]))).toThrow()
    expect(() => parseReportClosureConfig(config([
      { ...exact, actioned: { types: [spam, other] } },
    ]))).toThrow()
  })

  it('rejects account-wide closure outside a permanent account takedown', () => {
    expect(() =>
      parseReportClosureConfig(
        config([{ ...fallback, 'no-actioned': { includeAllOwned: true } }]),
      ),
    ).toThrow('requires a permanent account takedown')
  })

  it('rejects overlapping matches and unrestricted emitEvent selectors', () => {
    expect(() => parseReportClosureConfig(config([exact, exact]))).toThrow(
      'must be unique',
    )
    expect(() =>
      parseReportClosureConfig(
        config([{ ...exact, actioned: { allOwned: true } }]),
      ),
    ).toThrow()
  })

  it('loads saved rules with the earlier API names and writes the new keys', () => {
    const previous = config([
      {
        when: exact.when,
        reportAction: exact.actioned,
        closeReports: { includeAllOwned: true },
      },
    ])
    expect(parseReportClosureConfig(previous)).toEqual(
      config([
        {
          ...exact,
          'no-actioned': { includeAllOwned: true },
        },
      ]),
    )
    expect(() =>
      parseReportClosureConfig(
        config([{ ...exact, reportAction: exact.actioned }]),
      ),
    ).toThrow()
  })
})
