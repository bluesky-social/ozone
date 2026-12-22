import { Checkbox, Input, Select } from '@/common/forms'
import { HelpTooltip } from '@/common/HelpTooltip'
import { useState } from 'react'
import { useDebounce } from 'react-use'
import {
  formatModeratorDateTime,
  moderatorRangeDuration,
  moderatorRangeFromDuration,
  parseModeratorDateTime,
  parseModeratorRange,
  TIME_BLOCK_HOURS,
  type ModeratorDurationUnit,
  type ModeratorFilters,
  type ModeratorRange,
} from './moderatorActivity'

const fieldClass = 'h-10 w-full min-w-0 px-2 py-1.5 text-sm'
const fieldLabelClass = 'text-sm font-medium text-gray-700 dark:text-gray-100'
const columnClass = 'w-full min-w-0 sm:w-60'
const RANGE_DEBOUNCE_MS = 350

function dateTimeDraft(instant: string | undefined) {
  return {
    instant,
    value: instant ? formatModeratorDateTime(instant) : '',
  }
}

function durationDraft(
  range: ModeratorRange | undefined,
  preferredUnit?: ModeratorDurationUnit,
): { value: string; unit: ModeratorDurationUnit } {
  if (!range) return { value: String(TIME_BLOCK_HOURS), unit: 'hours' }
  const { value, unit } = moderatorRangeDuration(range, preferredUnit)
  // Eight decimal places preserve millisecond precision in hours and minutes.
  return { value: String(Number(value.toFixed(8))), unit }
}

function TimestampInput({
  id,
  value,
  onChange,
}: {
  id: string
  value: string
  onChange: (draft: ReturnType<typeof dateTimeDraft>) => void
}) {
  return (
    <Input
      id={id}
      type="datetime-local"
      step="any"
      className={`${fieldClass} dark:[color-scheme:dark]`}
      value={value}
      onChange={(event) => {
        const value = event.target.value
        onChange({ value, instant: parseModeratorDateTime(value) })
      }}
    />
  )
}

export function ModeratorDateRangePicker({
  period,
  range,
  onRangeChange,
}: {
  period: ModeratorFilters['period']
  range?: ModeratorRange
  onRangeChange: (range: ModeratorRange) => void
}) {
  const appliedKey = rangeKey(period, range)
  const [previousAppliedKey, setPreviousAppliedKey] = useState(appliedKey)
  const [submittedKey, setSubmittedKey] = useState<string>()
  const [start, setStart] = useState(() => dateTimeDraft(range?.startDate))
  const [end, setEnd] = useState(() => dateTimeDraft(range?.endDate))
  const [duration, setDuration] = useState(() => durationDraft(range))
  const [custom, setCustom] = useState(false)
  const [error, setError] = useState(!range)

  if (appliedKey !== previousAppliedKey) {
    setPreviousAppliedKey(appliedKey)
    // Keep the editor's unit and any subsequent edits when our URL update lands.
    if (appliedKey !== submittedKey) {
      setStart(dateTimeDraft(range?.startDate))
      setEnd(dateTimeDraft(range?.endDate))
      setDuration(durationDraft(range))
      setError(!range)
    }
    setSubmittedKey(undefined)
  }

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const draft = custom
    ? parseModeratorRange(start.instant ?? '', end.instant ?? '')
    : start.instant && duration.value
      ? moderatorRangeFromDuration(
          start.instant,
          Number(duration.value),
          duration.unit,
        )
      : undefined

  useDebounce(
    () => {
      setError(!draft)
      if (
        draft &&
        (draft.startDate !== range?.startDate ||
          draft.endDate !== range?.endDate)
      ) {
        setSubmittedKey(rangeKey('Custom', draft))
        onRangeChange(draft)
      }
    },
    RANGE_DEBOUNCE_MS,
    [appliedKey, draft?.startDate, draft?.endDate, custom],
  )

  const changeMode = (useCustom: boolean) => {
    if (useCustom) setEnd(dateTimeDraft(draft?.endDate))
    else if (draft) setDuration(durationDraft(draft, duration.unit))
    setCustom(useCustom)
  }
  const endFieldId = custom ? 'moderator-range-end' : 'moderator-range-duration'

  return (
    <div role="group" aria-label="Date range" className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className={columnClass}>
          <div className="flex h-5 items-center gap-1">
            <label htmlFor="moderator-range-start" className={fieldLabelClass}>
              Start
            </label>
            <HelpTooltip
              label="Time zone"
              content={`Time zone (${browserZone})`}
            />
          </div>
          <div className="mt-1">
            <TimestampInput
              id="moderator-range-start"
              value={start.value}
              onChange={setStart}
            />
          </div>
        </div>
        <div className={columnClass}>
          <div className="flex h-5 items-center justify-between gap-2">
            <label htmlFor={endFieldId} className={fieldLabelClass}>
              {custom ? 'End' : 'Duration'}
            </label>
            <Checkbox
              id="moderator-range-custom"
              label={<span className="text-xs">Custom</span>}
              checked={custom}
              onChange={(event) => changeMode(event.target.checked)}
              className="flex items-center [&>label]:cursor-pointer [&>label]:leading-5"
              inputClassName="!mr-0 !h-3.5 !w-3.5 shrink-0"
            />
          </div>
          <div className="mt-1">
            {custom ? (
              <TimestampInput
                id={endFieldId}
                value={end.value}
                onChange={setEnd}
              />
            ) : (
              <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-end gap-2">
                <Input
                  id={endFieldId}
                  type="number"
                  min={0}
                  step={duration.unit === 'days' ? 1 : 'any'}
                  className={fieldClass}
                  value={duration.value}
                  onChange={(event) =>
                    setDuration({ ...duration, value: event.target.value })
                  }
                />
                <Select
                  id="moderator-range-unit"
                  aria-label="Duration unit"
                  className="h-10 min-w-0 py-1.5 pl-2 pr-8 text-sm"
                  value={duration.unit}
                  onChange={(event) =>
                    setDuration({
                      ...duration,
                      unit: event.target.value as ModeratorDurationUnit,
                    })
                  }
                >
                  <option value="minutes">Minutes</option>
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                </Select>
              </div>
            )}
          </div>
        </div>
      </div>
      {error && !draft && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {custom
            ? 'Enter valid start and end times. End must be after start.'
            : 'Enter a valid start and a positive duration. Use a whole number for days.'}
        </p>
      )}
    </div>
  )
}

function rangeKey(period: ModeratorFilters['period'], range?: ModeratorRange) {
  return JSON.stringify([period, range?.startDate, range?.endDate])
}
