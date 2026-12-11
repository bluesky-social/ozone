import { useState } from 'react'
import { ToolsOzoneTeamDefs } from '@atproto/api'
import { ActionButton } from '@/common/buttons'
import { Card } from '@/common/Card'
import { copyToClipboard } from '@/common/CopyButton'
import { FormLabel, Textarea } from '@/common/forms'
import { useConfigurationContext } from '@/shell/ConfigurationContext'
import {
  DEFAULT_REPORT_CLOSURE_CONFIG,
  REPORT_CLOSURE_SCHEMA,
  parseReportClosureConfig,
  type ReportClosureConfig,
} from '@/setting/report-closure/reportClosureConfig'
import { validateJson } from '../custom-actions/validation'
import {
  useReportClosureSettings,
  useSaveReportClosureSettings,
} from '@/setting/report-closure/useReportClosureSettings'

const reportClosureInstructions = [
  '# Write Ozone report closure settings',
  'Generate the JSON value for the Ozone report page setting `tools.ozone.setting.reportClosure`. ' +
    'Use the administrator’s requested closure behavior and ask for any missing policy keys, report reason IDs, or exclusions. ' +
    'Once those details are clear, return a complete JSON object that follows the schema below.',
  '## Behavior',
  [
    '- Ozone uses the first matching rule in `defaults`. Put specific rules before catch-all rules. A rule matches on event, subject, and report reason. The report form supports labels, takedowns, and takedown reversals. Only takedown rules can specify a duration.',
    '- Set `when.reportTypes` to `"all"` to match any reason, including an unselected reason, or use a nonempty array of exact reason IDs. Omission leaves the rule inactive.',
    '- For takedowns and reversals, use Ozone policy keys in `when.policies`. Any listed policy can match. Omit it to match any policy.',
    '- To match an immediate permanent account takedown, use event type `tools.ozone.moderation.defs#modEventTakedown`, duration `0`, and subject type `com.atproto.admin.defs#repoRef`.',
    '- The No action checkbox appears checked when the matching rule includes `no-actioned`. Moderators can uncheck it. Actions taken from an appeal report resolve and close only that report.',
    '- For a subject takedown, include `actioned: {}` to preselect the current report reason. For a permanent account takedown, the current reason is preselected when an account rule matches. Set `actioned.types` to preselect a different exact reason.',
    '- Put labeler-wide No action exclusions in `global.no-actioned.excludedReportTypes`. Rules can add exclusions in their own `no-actioned.excludedReportTypes`. Preserve the supplied exclusions unless the administrator asks to change them. Appeals require explicit review.',
    '- `global` shares the `actioned` and `no-actioned` fields with each rule. A rule inherits global options for each block it supplies and can override individual fields. Exclusion lists are combined.',
    '- Use `no-actioned.reportTypes` to limit No action to a nonempty list of exact reasons. Omitting it targets all other eligible reasons in scope.',
    '- `no-actioned.includeAllOwned: true` and a nonempty `actioned.subjectTypes` list require a permanent account takedown. An owned-subject scope can include reports on the account, records, messages, and conversations across queues.',
  ].join('\n'),
  '## JSON Schema',
  [
    '```json',
    JSON.stringify(REPORT_CLOSURE_SCHEMA, null, 2),
    '```',
  ].join('\n'),
].join('\n\n')

export function ReportClosureSettings() {
  const { config, labelerAgent, serverConfig } = useConfigurationContext()
  if (serverConfig.role !== ToolsOzoneTeamDefs.ROLEADMIN) return null
  return <Editor key={`${config.did}:${labelerAgent.did}`} />
}

function Editor() {
  const settings = useReportClosureSettings()
  const save = useSaveReportClosureSettings()
  const [draft, setDraft] = useState<string>()
  const text =
    draft ??
    JSON.stringify(settings.data ?? DEFAULT_REPORT_CLOSURE_CONFIG, null, 2)

  const saveSettings = (value: ReportClosureConfig | null) =>
    save.mutate(value, { onSuccess: () => setDraft(undefined) })

  const [validationError, setValidationError] = useState('')

  return (
    <Card className="mt-4 p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <h4 className="font-medium">Report closure</h4>
        <ActionButton
          type="button"
          appearance="outlined"
          size="sm"
          className="shrink-0"
          onClick={() =>
            copyToClipboard(reportClosureInstructions, 'instructions ')
          }
        >
          Copy instructions
        </ActionButton>
      </div>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">
        The report page uses the first matching rule in <code>defaults</code>. Put
        labeler-wide exclusions in{' '}
        <code>global.no-actioned.excludedReportTypes</code>.
        Use Ozone policy keys in <code>when.policies</code> to match a
        selected policy. In <code>when.reportTypes</code>, enter{' '}
        <code>{'"all"'}</code> or a list of exact report reason IDs. Rules with
        this field omitted stay inactive. Set <code>no-actioned.reportTypes</code>{' '}
        to limit which reasons close as No action. Appeals stay open for explicit
        review.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          setValidationError('')
          try {
            saveSettings(parseReportClosureConfig(validateJson(text)))
          } catch (error) {
            setValidationError(
              error instanceof Error ? error.message : String(error),
            )
          }
        }}
      >
        <FormLabel
          label="Report closure configuration (JSON)"
          htmlFor="report-closure-settings"
        >
          <Textarea
            id="report-closure-settings"
            rows={8}
            className="w-full font-mono text-sm"
            value={settings.isLoading ? '' : text}
            disabled={settings.isLoading || save.isLoading}
            onChange={(event) => {
              setDraft(event.target.value)
              setValidationError('')
              save.reset()
            }}
          />
        </FormLabel>
        {settings.isError && (
          <p
            role="alert"
            className="mt-2 text-sm text-red-600 dark:text-red-400"
          >
            Could not load the saved settings. Saving replaces them with the
            configuration shown here.
          </p>
        )}
        {(validationError || save.isError) && (
          <p
            role="alert"
            className="mt-2 text-sm text-red-600 dark:text-red-400"
          >
            {validationError ||
              (save.error instanceof Error
                ? save.error.message
                : 'Could not save report closure settings.')}
          </p>
        )}
        {save.isSuccess && (
          <p role="status" className="mt-2 text-sm">
            Report closure settings updated.
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          <ActionButton
            type="button"
            appearance="outlined"
            disabled={
              settings.isLoading ||
              save.isLoading ||
              (settings.data === null && draft === undefined)
            }
            onClick={() => {
              setValidationError('')
              if (settings.data === null) setDraft(undefined)
              else saveSettings(null)
            }}
          >
            Restore defaults
          </ActionButton>
          <ActionButton
            type="submit"
            appearance="primary"
            disabled={
              settings.isLoading || save.isLoading || draft === undefined
            }
          >
            Save settings
          </ActionButton>
        </div>
      </form>
    </Card>
  )
}
