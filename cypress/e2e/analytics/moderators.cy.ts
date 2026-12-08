/// <reference types="cypress" />
import type { ActivityRow } from '../../../components/reports/moderatorActivity'
import {
  SERVER_URL,
  mockOzoneMetaResponse,
  mockOzoneDidDataResponse,
  mockLabelerServiceRecordResponse,
} from '../../support/api'

const BASE_URL = Cypress.env('BASE_URL') || 'http://127.0.0.1:3000'
const actor = 'did:plc:tfeay256xpz3vf5v5d3cxykt'
const row = (
  id: number,
  source: ActivityRow['source'] = 'activity',
  extra: Partial<ActivityRow> = {},
): ActivityRow => {
  const createdAt = `2026-04-05T12:00:${String(id).padStart(2, '0')}.000Z`
  return {
    id,
    source,
    createdBy: actor,
    createdAt,
    type:
      source === 'event'
        ? 'tools.ozone.moderation.defs#modEventLabel'
        : 'noteActivity',
    reportId: 42,
    ...(source === 'event'
      ? {
          event: {
            id,
            createdBy: actor,
            creatorHandle: 'alice.test',
            createdAt,
            subject: { $type: 'com.atproto.admin.defs#repoRef', did: actor },
            subjectBlobCids: [],
            event: {
              $type: 'tools.ozone.moderation.defs#modEventLabel',
              createLabelVals: ['spam'],
              negateLabelVals: [],
              comment: 'Enforcement rationale',
            },
          },
        }
      : {
          activity: {
            id,
            reportId: 42,
            isAutomated: false,
            createdBy: actor,
            createdAt,
            activity: { $type: 'tools.ozone.report.defs#noteActivity' },
            internalNote: 'Review rationale',
          },
        }),
    ...extra,
  }
}

function visitModerators(
  role = 'roleAdmin',
  suffix = '',
  selectedModerator = actor,
  onBeforeLoad?: (win: Cypress.AUTWindow) => void,
) {
  cy.viewport(1280, 1000)
  cy.clock(Date.UTC(2026, 3, 5, 12, 30), [
    'Date',
    'setInterval',
    'clearInterval',
  ])
  cy.intercept('GET', `${SERVER_URL}/tools.ozone.team.listMembers*`, {
    members: [
      {
        did: actor,
        role: 'tools.ozone.team.defs#roleModerator',
        profile: { did: actor, handle: 'alice.test', displayName: 'Alice' },
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        disabled: false,
      },
    ],
  }).as('members')
  cy.intercept('GET', `${SERVER_URL}/tools.ozone.queue.listQueues*`, {
    queues: [
      {
        id: 1,
        name: 'Review',
        stats: {},
        enabled: true,
        createdBy: actor,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  })
  cy.intercept('GET', `${SERVER_URL}/tools.ozone.report.getHistoricalStats*`, {
    stats: [{ date: '2026-04-05', closedCount: 1 }],
  }).as('moderatorStats')
  cy.intercept('GET', `${SERVER_URL}/tools.ozone.report.getLiveStats*`, {
    stats: {},
  }).as('liveStats')
  cy.intercept('GET', `${SERVER_URL}/app.bsky.actor.getProfile*`, {
    did: actor,
    handle: 'alice.test',
    displayName: 'Alice',
  })
  cy.fixture('auth.json').then((auth) => {
    auth.ozoneServerConfigResponse.viewer = {
      role: `tools.ozone.team.defs#${role}`,
    }
    mockOzoneMetaResponse({ body: auth.ozoneMetaResponse })
    mockOzoneDidDataResponse({ body: auth.ozoneDidDataResponse })
    mockLabelerServiceRecordResponse({ body: auth.getLabelerRecordResponse })
    cy.visit(
      `${BASE_URL}/analytics?tab=moderators&moderatorDid=${selectedModerator}${suffix}`,
      { onBeforeLoad },
    )
    cy.login(auth)
  })
}

function setRangeField(field: string, value: string) {
  cy.get(`#moderator-range-${field}`).clear()
  cy.get(`#moderator-range-${field}`).type(value, { delay: 0 })
}

function localTimestamp(win: Cypress.AUTWindow, instant: string) {
  const date = new win.Date(instant)
  return new win.Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

describe('Moderator activity review', () => {
  it('places the filters under the history heading and applies the period to stats and activity', () => {
    const requests: { url: URL; signal: AbortSignal | null | undefined }[] = []
    cy.intercept(
      'GET',
      `${SERVER_URL}/tools.ozone.report.queryModeratorActivity*`,
      {
        rows: [row(3, 'event'), row(2), row(1)],
      },
    ).as('activity')
    visitModerators(
      'roleAdmin',
      '&period=TimeBlock&view=live&activityQueue=1&includeAutomated=true',
      '',
      (win) => {
        const fetch = win.fetch.bind(win)
        cy.stub(win, 'fetch').callsFake(
          (input: RequestInfo | URL, init?: RequestInit) => {
            const request = input instanceof win.Request ? input : undefined
            const url = new URL(
              request?.url ?? String(input),
              win.location.origin,
            )
            if (
              /tools\.ozone\.report\.(queryModeratorActivity|getHistoricalStats)$/.test(
                url.pathname,
              )
            ) {
              requests.push({ url, signal: init?.signal ?? request?.signal })
            }
            return fetch(input, init)
          },
        )
      },
    )
    cy.get('[aria-label="Moderator list"]').should('be.visible')
    cy.location('search').should('not.contain', 'period=')
    cy.get('@activity.all').should('have.length', 0)
    cy.get('@moderatorStats.all').should('have.length', 0)
    cy.wait('@members')
    cy.get('[aria-label="Search moderators"]').type('Alice')
    cy.wait('@members').its('request.query.q').should('equal', 'Alice')
    cy.contains('[aria-label="Moderator list"] button', 'Alice').click()
    cy.get('[aria-label="Moderator list"]').should('not.exist')
    cy.window().then((win) => {
      const start = new win.Date()
      const end = new win.Date()
      const startHour = Math.floor(start.getHours() / 8) * 8
      start.setHours(startHour, 0, 0, 0)
      end.setHours(startHour + 8, 0, 0, 0)
      cy.wait('@activity').then(({ request }) => {
        expect(request.query.createdAfter).to.equal(start.toISOString())
        expect(request.query.createdBefore).to.equal(end.toISOString())
        for (const field of ['queueId', 'includeAutomated', 'refresh'])
          expect(request.query).not.to.have.property(field)
      })
      cy.get('#moderator-range-start').should(
        'have.value',
        localTimestamp(win, start.toISOString()),
      )
    })
    cy.contains('h1', 'Alice').should('be.visible')
    cy.get('[aria-label="Statistics period"]').should('not.exist')
    cy.contains('h2', /^Summary$/).should('be.visible')
    cy.get('#moderator-range-start').should('be.visible')
    cy.wait('@moderatorStats').then(({ request }) => {
      expect(request.query.startDate).to.equal('2026-04-05T00:00:00.000Z')
      expect(request.query.endDate).to.equal('2026-04-05T00:00:00.000Z')
    })
    cy.get('[data-activity-id]').should('have.length', 3)
    cy.get('[data-activity-id]')
      .first()
      .should('contain', 'Moderation event')
      .and('contain', 'Enforcement rationale')
      .and('contain', 'spam')
    cy.window().then((win) => {
      const formatter = new win.Intl.DateTimeFormat('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
      for (const { id, source, createdAt } of [row(3, 'event'), row(2)]) {
        cy.get(`[data-activity-id="${source}:${id}"] time`).should(($time) => {
          expect($time).to.have.attr('datetime', createdAt)
          expect($time).to.have.text(formatter.format(new win.Date(createdAt)))
        })
      }
    })
    cy.contains('Review rationale').should('exist')
    cy.contains('summary', 'Inspect').should('not.exist')
    cy.get('[aria-label="Activity queue"]').should('not.exist')
    cy.contains('Include automated activity').should('not.exist')
    cy.window().then((win) => {
      const start = new win.Date()
      const end = new win.Date()
      const localHour = Math.floor(start.getHours() / 8) * 8
      start.setDate(start.getDate() - 1)
      end.setDate(end.getDate() - 1)
      start.setHours(localHour, 0, 0, 0)
      end.setHours(localHour + 8, 0, 0, 0)
      setRangeField('start', localTimestamp(win, start.toISOString()))
      cy.wait('@moderatorStats').then(({ request }) => {
        const lastDay = new win.Date(end.getTime() - 1)
          .toISOString()
          .slice(0, 10)
        expect(request.query.moderatorDid).to.equal(actor)
        expect(request.query.startDate).to.equal(
          `${start.toISOString().slice(0, 10)}T00:00:00.000Z`,
        )
        expect(request.query.endDate).to.equal(`${lastDay}T00:00:00.000Z`)
        for (const field of ['queueId', 'types', 'includeAutomated'])
          expect(request.query).not.to.have.property(field)
      })
      cy.wait('@activity').then(({ request }) => {
        expect(request.query.createdAfter).to.equal(start.toISOString())
        expect(request.query.createdBefore).to.equal(end.toISOString())
      })
    })
    cy.get('[data-activity-id]').should('have.length', 3)
    cy.contains('h2', /^Summary$/).should('be.visible')
    cy.get('[aria-label="Moderator analytics"]').then(($view) => {
      const stats = $view.find('[aria-label="Overview metrics"]')[0]
      const controls = $view.find('[aria-label="Activity filters"]')[0]
      const dateRange = $view.find('[aria-label="Date range"]')[0]
      const activityTypes = $view.find(
        'button[aria-controls="moderator-activity-filters"]',
      )[0]
      const duration = $view.find('#moderator-range-duration')[0]
      const durationLabel = $view.find(
        'label[for="moderator-range-duration"]',
      )[0]
      const custom = $view.find('#moderator-range-custom')[0]
      const unit = $view.find('#moderator-range-unit')[0]
      const historyHeading = $view
        .find('h2')
        .filter((_, heading) => heading.textContent === 'Activity history')[0]
      const history = $view.find('[aria-label="Moderator activity"]')[0]
      expect(
        stats.compareDocumentPosition(historyHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.to.equal(0)
      expect(
        historyHeading.compareDocumentPosition(controls) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.to.equal(0)
      expect(
        controls.compareDocumentPosition(history) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).not.to.equal(0)
      expect(activityTypes.getBoundingClientRect().top).to.be.at.least(
        dateRange.getBoundingClientRect().bottom,
      )
      expect(unit.getBoundingClientRect().bottom).to.equal(
        duration.getBoundingClientRect().bottom,
      )
      expect(unit.getAttribute('aria-label')).to.equal('Duration unit')
      expect(custom.getBoundingClientRect().left).to.be.at.least(
        durationLabel.getBoundingClientRect().right,
      )
      expect(custom.getBoundingClientRect().bottom).to.be.at.most(
        duration.getBoundingClientRect().top,
      )
    })
    cy.contains('button', 'Activity types').click()
    cy.get('[id="activity-type-noteActivity"]').check()
    cy.wait('@activity')
      .its('request.query.types')
      .should('equal', 'noteActivity')
    cy.location('search')
      .should('contain', 'period=Custom')
      .and('not.contain', 'view=')
      .and('not.contain', 'activityQueue')
      .and('not.contain', 'includeAutomated')
    cy.contains('button', /^Reset$/).click()
    cy.wait('@activity')
      .its('request.query')
      .should('not.have.property', 'types')
    cy.get('a[aria-label="Back to moderators"]').click()
    cy.get('[aria-label="Moderator list"]').should('be.visible')
    cy.contains('h2', /^Summary$/).should('not.exist')
    cy.location('search')
      .should('not.contain', 'period=')
      .and('not.contain', 'moderatorDid')
    cy.go('back')
    cy.wait('@activity')
    cy.get('[data-activity-id]').should('have.length', 3)
    cy.get('#moderator-range-custom').should('not.be.checked')
    cy.get('#moderator-range-start').should(
      'have.attr',
      'type',
      'datetime-local',
    )
    cy.get('#moderator-range-duration').should('have.value', '8')
    cy.get('#moderator-range-unit').should('have.value', 'hours')
    cy.get('#moderator-range-end').should('not.exist')
    cy.window().then((win) => {
      const zone = new win.Intl.DateTimeFormat().resolvedOptions().timeZone
      cy.contains('[role="tooltip"]', `Time zone (${zone})`).should('not.exist')
      cy.get('button[aria-label="Time zone"]').focus()
      cy.contains('[role="tooltip"]', `Time zone (${zone})`).should(
        'be.visible',
      )
      cy.get('button[aria-label="Time zone"]').blur()
      cy.contains('Activity at the end time is excluded.').should('not.exist')
      const start = '2026-04-04T22:00:00.000Z'
      const end = '2026-04-05T02:00:00.000Z'
      setRangeField('start', localTimestamp(win, start))
      setRangeField('duration', '240')
      cy.get('#moderator-range-unit').select('minutes')
      cy.get('#moderator-range-custom').check()
      cy.get('#moderator-range-custom').should('be.checked')
      cy.get('#moderator-range-duration').should('not.exist')
      cy.get('#moderator-range-unit').should('not.exist')
      cy.get('#moderator-range-end').should(
        'have.attr',
        'type',
        'datetime-local',
      )
      cy.get('#moderator-range-end').should(
        'have.value',
        localTimestamp(win, end),
      )
      cy.viewport(320, 900)
      cy.get('#moderator-range-start')
        .closest('[aria-label="Date range"]')
        .should(($range) => {
          const { left, right } = $range[0].getBoundingClientRect()
          expect(left).to.be.at.least(0)
          expect(right).to.be.at.most(320)
        })
      cy.viewport(1280, 1000)
      cy.get('#moderator-range-custom').uncheck()
      cy.get('#moderator-range-duration').should('have.value', '240')
      cy.get('#moderator-range-unit').should('have.value', 'minutes')
    })
    cy.wait('@activity').then(({ request }) => {
      expect(request.query.createdAfter).to.equal('2026-04-04T22:00:00.000Z')
      expect(request.query.createdBefore).to.equal('2026-04-05T02:00:00.000Z')
    })
    cy.get('button[aria-label="Summary date coverage"]').focus()
    cy.contains(
      '[role="tooltip"]',
      'Includes April 4, 2026 to April 5, 2026 (UTC)',
    ).should('be.visible')
    cy.get('[aria-label="Live refresh"]').should('be.disabled')
    setRangeField('duration', '2')
    cy.get('#moderator-range-unit').select('days')
    cy.wait('@activity').then(({ request }) => {
      expect(request.query.createdAfter).to.equal('2026-04-04T22:00:00.000Z')
      expect(request.query.createdBefore).to.equal('2026-04-06T22:00:00.000Z')
    })
    cy.get('button[aria-label="Summary date coverage"]').focus()
    cy.contains(
      '[role="tooltip"]',
      'Includes April 4, 2026 to April 6, 2026 (UTC)',
    ).should('be.visible')

    cy.get('#moderator-range-duration').should('have.value', '2')
    cy.get('#moderator-range-unit').should('have.value', 'days').select('hours')
    setRangeField('duration', '4')
    cy.window().then((win) => {
      setRangeField('start', localTimestamp(win, '2026-04-04T23:00:00.000Z'))
    })
    cy.wait('@activity').then(({ request }) => {
      expect(request.query.createdAfter).to.equal('2026-04-04T23:00:00.000Z')
      expect(request.query.createdBefore).to.equal('2026-04-05T03:00:00.000Z')
    })

    cy.get('#moderator-range-custom').should('not.be.checked').check()
    cy.window().then((win) => {
      setRangeField('end', localTimestamp(win, '2026-04-04T23:00:00.000Z'))
      cy.contains('[role="alert"]', 'End must be after start.').should(
        'be.visible',
      )

      setRangeField('end', localTimestamp(win, '2026-04-05T04:30:00.000Z'))
    })
    cy.wait('@activity').then(({ request }) => {
      expect(request.query.createdAfter).to.equal('2026-04-04T23:00:00.000Z')
      expect(request.query.createdBefore).to.equal('2026-04-05T04:30:00.000Z')
    })

    const slowEnd = '2026-04-08T22:00:00.000Z'
    const finalEnd = '2026-04-09T22:00:00.000Z'
    const summaryEnd = '2026-04-08T00:00:00.000Z'
    cy.intercept(
      {
        pathname: '**/tools.ozone.report.queryModeratorActivity',
        query: { createdBefore: slowEnd },
      },
      { delay: 5_000, body: { rows: [row(7)] } },
    )
    cy.intercept(
      {
        pathname: '**/tools.ozone.report.getHistoricalStats',
        query: { endDate: summaryEnd },
      },
      { delay: 5_000, body: { stats: [] } },
    )
    cy.intercept(
      {
        pathname: '**/tools.ozone.report.queryModeratorActivity',
        query: { createdBefore: finalEnd },
      },
      { rows: [row(3)] },
    ).as('finalActivity')
    const slowRequests = () =>
      requests.filter(
        ({ url }) =>
          url.searchParams.get('createdBefore') === slowEnd ||
          url.searchParams.get('endDate') === summaryEnd,
      )
    cy.window().then((win) =>
      setRangeField('end', localTimestamp(win, slowEnd)),
    )
    cy.wrap(null).should(() => {
      const pending = slowRequests().filter(
        ({ signal }) => signal?.aborted === false,
      )
      expect(
        pending.some(({ url }) => url.searchParams.has('createdBefore')),
      ).to.equal(true)
      expect(
        pending.some(({ url }) => url.searchParams.has('endDate')),
      ).to.equal(true)
    })
    cy.window().then((win) =>
      setRangeField('end', localTimestamp(win, finalEnd)),
    )
    cy.wait('@finalActivity')
      .its('request.query.createdBefore')
      .should('equal', finalEnd)
    cy.wrap(null).should(() => {
      for (const { signal } of slowRequests())
        expect(signal?.aborted).to.equal(true)
    })
  })

  it('pauses refresh while focusing activity or paging', () => {
    cy.intercept(
      'GET',
      `${SERVER_URL}/tools.ozone.report.queryModeratorActivity*`,
      (req) => {
        if (req.query.cursor) req.reply({ rows: [row(0)] })
        else req.reply({ rows: [row(2), row(1)], cursor: 'older' })
      },
    ).as('activity')
    visitModerators()
    cy.wait('@activity')
    cy.get('[aria-label="Live refresh"]').click()
    cy.get('[data-activity-id]').first().find('a').first().focus()
    let inspectedTop = 0
    cy.get('[data-activity-id]')
      .first()
      .then(($row) => {
        inspectedTop = $row[0].getBoundingClientRect().top
      })
    cy.tick(30_000)
    cy.get('@activity.all').should('have.length', 1)
    cy.focused().should('have.prop', 'tagName', 'A')
    cy.get('[data-activity-id]')
      .first()
      .should(($row) => {
        expect($row[0].getBoundingClientRect().top).to.be.closeTo(
          inspectedTop,
          1,
        )
      })
    cy.contains('button', 'Load older activity').click()
    cy.wait('@activity').its('request.query.cursor').should('equal', 'older')
    cy.get('[data-activity-id]').should('have.length', 3)
    cy.tick(30_000)
    cy.get('@activity.all').should('have.length', 2)
    cy.contains('a', 'Report #42')
      .first()
      .should('have.attr', 'href', '/reports/42?activityReview=true')
    cy.screenshot('moderator-activity-history', { capture: 'viewport' })
  })

  it('toggles live refresh and pauses when hidden or viewing a custom range', () => {
    cy.intercept(
      'GET',
      `${SERVER_URL}/tools.ozone.report.queryModeratorActivity*`,
      { rows: [row(1)] },
    ).as('activity')
    visitModerators()
    cy.wait('@activity')
    cy.get('[data-activity-id]').should('have.length', 1)
    cy.get('[aria-label="Live refresh"]')
      .should('have.attr', 'aria-pressed', 'false')
      .and('have.attr', 'title', 'Enable live refresh')
    cy.tick(60_000)
    cy.get('@activity.all').should('have.length', 1)
    cy.contains('button', /^Refresh$/).should('not.exist')
    cy.get('[aria-label="Live refresh"]').click()
    cy.get('[aria-label="Live refresh"]')
      .should('have.attr', 'aria-pressed', 'true')
      .and('have.attr', 'title', 'Pause live refresh')
    cy.tick(30_000)
    cy.wait('@activity')
    cy.get('@activity.all').should('have.length', 2)
    cy.get('[aria-label="Live refresh"]').click()
    cy.tick(60_000)
    cy.get('@activity.all').should('have.length', 2)
    cy.get('[aria-label="Live refresh"]').click()
    cy.document().then((doc) =>
      Object.defineProperty(doc, 'visibilityState', {
        configurable: true,
        value: 'hidden',
      }),
    )
    cy.tick(30_000)
    cy.get('@activity.all').should('have.length', 2)
    cy.document().then((doc) =>
      Object.defineProperty(doc, 'visibilityState', {
        configurable: true,
        value: 'visible',
      }),
    )
    cy.clock().invoke('setSystemTime', Date.UTC(2026, 3, 6, 12, 30))
    cy.tick(30_000)
    cy.contains('[role="status"]', 'Your current review is preserved.').should(
      'not.exist',
    )
    cy.get('@activity.all').should('have.length', 2)
    setRangeField('duration', '9')
    cy.wait('@activity')
    cy.get('[aria-label="Live refresh"]')
      .should('be.disabled')
      .and('have.attr', 'aria-pressed', 'false')
    cy.tick(30_000)
    cy.get('@activity.all').should('have.length', 3)
  })

  it('retains a previous-day review at UTC midnight', () => {
    cy.intercept(
      'GET',
      `${SERVER_URL}/tools.ozone.report.queryModeratorActivity*`,
      { rows: [row(1)] },
    ).as('activity')
    visitModerators('roleAdmin', '&period=Today')
    cy.wait('@activity')
    cy.window().then((win) => {
      cy.get('#moderator-range-start').should(
        'have.value',
        localTimestamp(win, '2026-04-05T00:00:00.000Z'),
      )
    })
    cy.clock().invoke('setSystemTime', Date.UTC(2026, 3, 6))
    cy.tick(30_000)
    cy.contains('A new UTC day has started.').should('be.visible')
    cy.get('@activity.all').should('have.length', 1)
    cy.get('[data-activity-id]').should('have.length', 1)
    cy.contains('button', 'Show current period').click()
    cy.wait('@activity')
      .its('request.query.createdAfter')
      .should('equal', '2026-04-06T00:00:00.000Z')
  })

  for (const role of ['roleModerator', 'roleTriage', 'roleVerifier']) {
    it(`denies direct access for ${role}`, () => {
      cy.intercept(
        'GET',
        `${SERVER_URL}/tools.ozone.report.queryModeratorActivity*`,
        { rows: [] },
      ).as('activity')
      visitModerators(role)
      cy.contains('Moderator activity is available to admins only.').should(
        'be.visible',
      )
      cy.get('@activity.all').should('have.length', 0)
      cy.get('@moderatorStats.all').should('have.length', 0)
      cy.contains('a', 'Back to Analytics').click()
      cy.contains('[role="tab"]', 'Moderators').should('not.exist')
    })
  }
})
