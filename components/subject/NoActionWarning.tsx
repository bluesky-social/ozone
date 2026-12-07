import { Alert } from '@/common/Alert'

export const hasNoActionTag = (status?: { tags?: string[] } | null) =>
  status?.tags?.includes('no-action') === true

export function NoActionWarning() {
  return (
    <div role="alert" className="mb-3">
      <Alert
        type="warning"
        title="Account tagged no-action"
        body="Review the account and any moderator notes before taking action."
        showIcon
      />
    </div>
  )
}
