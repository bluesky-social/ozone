import { ExclamationTriangleIcon } from '@heroicons/react/20/solid'
import { classNames } from '@/lib/util'

export function VersionsUnavailable({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <span
      className={classNames(
        'inline-flex items-center gap-1 text-xs text-yellow-700 dark:text-yellow-300',
        className,
      )}
    >
      <ExclamationTriangleIcon className="h-3 w-3" aria-hidden="true" />
      {children}
    </span>
  )
}
