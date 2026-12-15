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
const manualReview = 'com.example.moderation.defs#reasonManualReview'
const followUp = 'com.example.moderation.defs#reasonFollowUp'
const accountTargets = [{ subjectType: ACCOUNT_SUBJECT, durationInHours: 0 }]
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
const config = (defaults: unknown[], global: unknown = {}) => ({
  version: 1,
  global,
  defaults,
})

describe('report closure defaults', () => {
  it('starts with no configured exclusions and leaves appeals for explicit review', () => {
    expect(DEFAULT_REPORT_CLOSURE_CONFIG).toEqual(
      config([], { 'no-actioned': { excludedReportTypes: [] } }),
    )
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
        accountTargets,
        reason,
      )

    expect(find()).toBeUndefined()
    expect(find(spam)).toBeUndefined()
  })

  it('uses the first applicable rule in list order', () => {
    const settings = parseReportClosureConfig(config([exact, fallback]))
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        accountTargets,
        spam,
      ),
    ).toEqual(exact)
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        [{ subjectType: ACCOUNT_SUBJECT, durationInHours: 24 }],
        spam,
      ),
    ).toEqual(fallback)
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        accountTargets,
        other,
      ),
    ).toEqual(fallback)
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        [{ subjectType: RECORD_SUBJECT, durationInHours: 0 }],
        spam,
      ),
    ).toBeUndefined()
    expect(
      findReportClosureDefault(
        parseReportClosureConfig(config([fallback, exact])),
        MOD_EVENTS.TAKEDOWN,
        accountTargets,
        spam,
      ),
    ).toEqual(fallback)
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
      config([exactPolicyDefault, policyDefault, exact, fallback]),
    )
    const find = (reason?: string, policy?: string) =>
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        accountTargets,
        reason,
        policy,
      )

    expect(find(undefined, 'Account Authenticity')).toEqual(policyDefault)
    expect(find(undefined, 'Spam')).toEqual(policyDefault)
    expect(find(spam, 'Account Authenticity')).toEqual(exactPolicyDefault)
    expect(find(spam, 'Another policy')).toEqual(exact)
    expect(find(undefined, 'Another policy')).toEqual(fallback)
    expect(find()).toEqual(fallback)
  })

  it('evaluates records and their cascaded account takedowns in rule order', () => {
    const recordDefault = {
      when: { ...fallback.when, subject: { $type: RECORD_SUBJECT } },
      'no-actioned': { reportTypes: [other] },
    }
    const settings = parseReportClosureConfig(config([recordDefault, exact]))
    expect(
      findReportClosureDefault(
        settings,
        MOD_EVENTS.TAKEDOWN,
        [...accountTargets, { subjectType: RECORD_SUBJECT, durationInHours: 0 }],
        spam,
      ),
    ).toEqual(recordDefault)
  })

  it('inherits global options and adds rule exclusions to the global list', () => {
    const settings = parseReportClosureConfig(config([
      {
        ...exact,
        'no-actioned': { reportTypes: [spam], excludedReportTypes: [followUp] },
      },
    ], {
      actioned: { types: [spam] },
      'no-actioned': { reportTypes: [other], excludedReportTypes: [manualReview] },
    }))
    expect(
      findReportClosureDefault(settings, MOD_EVENTS.TAKEDOWN, accountTargets, spam),
    ).toMatchObject({
      actioned: { ...exact.actioned, types: [spam] },
      'no-actioned': {
        reportTypes: [spam],
        excludedReportTypes: [manualReview, followUp],
      },
    })
    expect(findReportClosureDefault(
      parseReportClosureConfig(config([exact], settings.global)),
      MOD_EVENTS.TAKEDOWN,
      accountTargets,
      spam,
    )?.['no-actioned']).toBeUndefined()
  })

  it('rejects invalid selectors and empty or duplicate Actioned reasons', () => {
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
    for (const types of [[], [spam, spam]]) {
      expect(() =>
        parseReportClosureConfig(config([{ ...exact, actioned: { types } }])),
      ).toThrow()
    }
  })

  it('rejects account-wide closure outside a permanent account takedown', () => {
    expect(() =>
      parseReportClosureConfig(
        config([{ ...fallback, 'no-actioned': { includeAllOwned: true } }]),
      ),
    ).toThrow('requires a permanent account takedown')
  })

  it.each([MOD_EVENTS.LABEL, MOD_EVENTS.REVERSE_TAKEDOWN])(
    'allows subject-only rules for %s',
    ($type) => {
      const rule = {
        ...fallback,
        when: { ...fallback.when, event: { $type } },
      }
      expect(parseReportClosureConfig(config([rule])).defaults).toEqual([rule])
      expect(() =>
        parseReportClosureConfig(
          config([{ ...rule, 'no-actioned': { includeAllOwned: true } }]),
        ),
      ).toThrow('requires a permanent account takedown')
    },
  )

  it('rejects unrestricted emitEvent selectors', () => {
    expect(() =>
      parseReportClosureConfig(
        config([{ ...exact, actioned: { allOwned: true } }]),
      ),
    ).toThrow()
  })

  it('moves saved exclusions to global and loads the earlier API field names', () => {
    const previous = {
      version: 1,
      excludedReportTypes: [manualReview],
      defaults: [
        {
          when: exact.when,
          reportAction: exact.actioned,
          closeReports: { includeAllOwned: true },
        },
      ],
    }
    expect(parseReportClosureConfig(previous)).toEqual(
      config([
        {
          ...exact,
          'no-actioned': { includeAllOwned: true },
        },
      ], { 'no-actioned': { excludedReportTypes: [manualReview] } }),
    )
    expect(() =>
      parseReportClosureConfig(
        config([{ ...exact, reportAction: exact.actioned }]),
      ),
    ).toThrow()
  })
})
