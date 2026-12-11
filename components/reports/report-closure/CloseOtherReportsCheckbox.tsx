import { HelpTooltip } from '@/common/HelpTooltip'
import { Checkbox } from '@/common/forms'
import type { ComponentProps } from 'react'
import { getReasonLabel } from '../helpers/getType'

function getTooltipReasonLabel(reason: string): string {
  const label = getReasonLabel(reason)
  return label !== reason && reason.startsWith('com.atproto.')
    ? `${label} (legacy)`
    : label
}

export function CloseOtherReportsCheckbox({
  includeAllOwned,
  isAccount,
  excludedReasons,
  ...checkbox
}: {
  includeAllOwned: boolean
  isAccount?: boolean
  excludedReasons?: readonly string[]
} & Pick<
  ComponentProps<typeof Checkbox>,
  'name' | 'checked' | 'defaultChecked' | 'disabled' | 'onChange' | 'form'
>) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        {...checkbox}
        className="flex items-center leading-4"
        label="Close other eligible reports as no-action"
      />
      <HelpTooltip
        label="No-action scope and exclusions"
        maxHeight="min(18rem, 45dvh)"
        width="19rem"
        content={
          <>
            <p>
              {includeAllOwned
                ? 'Closes other eligible reports on this account and all its subjects as no-action.'
                : isAccount
                  ? 'Closes other eligible reports on this account only as no-action.'
                  : 'Closes other eligible reports on this subject only as no-action.'}
            </p>
            {excludedReasons ? (
              <>
                <p className="mt-2 font-semibold">Excluded from No action</p>
                <ul className="mt-1 list-disc space-y-1 pl-4">
                  {excludedReasons.map((reason) => (
                    <li key={reason} className="break-words">
                      {getTooltipReasonLabel(reason)}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-2">No action exclusions are unavailable.</p>
            )}
          </>
        }
      />
    </div>
  )
}
