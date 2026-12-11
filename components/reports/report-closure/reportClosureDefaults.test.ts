import { describe, expect, it } from 'vitest'
import {
  getReportClosureReasons,
  parseReportClosureExclusions,
} from '@/setting/report-closure/reportClosureReasons'
import {
  getNoActionReasonsForRule,
  getOtherReportsClosure,
  getTakedownReportAction,
} from './reportClosureDefaults'

const spam = 'com.atproto.moderation.defs#reasonSpam'
const appeal = 'tools.ozone.report.defs#reasonAppeal'
const unadvertisedReason = 'com.example.moderation.defs#reasonUnadvertised'
const custom = 'com.example.moderation.defs#reasonMisuse'
const customProtected = 'com.example.moderation.defs#reasonManualReview'

describe('report closure exclusions', () => {
  it('accepts exact custom reason IDs and rejects invalid lists', () => {
    expect(parseReportClosureExclusions([custom, custom])).toEqual([custom])
    expect(() => parseReportClosureExclusions(custom)).toThrow()
    expect(() => parseReportClosureExclusions([custom, 'Spam'])).toThrow()
  })

  it('uses the labeler’s advertised reasons for both closure passes', () => {
    const { eligibleActionedReasons, eligibleNoActionReasons } =
      getReportClosureReasons(
        [customProtected],
        [custom, customProtected, spam, appeal],
      )
    expect(eligibleActionedReasons).toEqual([custom, customProtected, spam])
    expect(eligibleNoActionReasons).toEqual([custom, spam])
    expect(
      getTakedownReportAction(
        eligibleActionedReasons,
        [customProtected, appeal, unadvertisedReason],
        true,
      ),
    ).toMatchObject({ types: [customProtected] })
    expect(
      getOtherReportsClosure(eligibleNoActionReasons, 'did:plc:alice', true, [
        custom,
      ]),
    ).toMatchObject({ reportTypes: [spam], excludedReportTypes: [custom] })
  })

  it('limits No action to configured eligible reasons and skips an empty match', () => {
    const eligible = [spam, custom, 'tools.ozone.report.defs#reasonOther']
    expect(
      getOtherReportsClosure(
        eligible,
        'did:plc:alice',
        true,
        [spam],
        undefined,
        { reportTypes: [spam, custom, unadvertisedReason] },
      ),
    ).toMatchObject({ reportTypes: [custom], excludedReportTypes: [spam] })
    expect(
      getOtherReportsClosure(
        eligible,
        'did:plc:alice',
        true,
        [spam],
        undefined,
        { reportTypes: [spam, unadvertisedReason] },
      ),
    ).toBeUndefined()
  })

  it('applies rule exclusions to both the checkbox and the No action request', () => {
    const eligible = [spam, custom, customProtected]
    const options = { excludedReportTypes: [customProtected] }
    expect(getNoActionReasonsForRule(eligible, [appeal], options)).toEqual({
      eligibleReasons: [spam, custom],
      excludedReasons: [appeal, customProtected],
    })
    expect(
      getOtherReportsClosure(
        eligible, 'did:plc:alice', true, [spam], undefined, options,
      ),
    ).toMatchObject({
      reportTypes: [custom],
      excludedReportTypes: [spam, customProtected],
    })
  })

  it('leaves all reports open when a labeler advertises an empty catalog', () => {
    const { eligibleActionedReasons, eligibleNoActionReasons } =
      getReportClosureReasons([], [])
    expect(
      getTakedownReportAction(eligibleActionedReasons, [spam], true),
    ).toBeUndefined()
    expect(
      getOtherReportsClosure(eligibleNoActionReasons, 'did:plc:alice', true, [
        spam,
      ]),
    ).toBeUndefined()
  })
})
