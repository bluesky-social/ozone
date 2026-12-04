import { AppBskyFeedDefs } from '@atproto/api'
import { PencilIcon } from '@heroicons/react/20/solid'
import { useEditedAt } from '@/lib/postVersions'

/**
 * " · edited" after a post's timestamp, when the author has edited the post.
 */
export function EditedMarker({ post }: { post: AppBskyFeedDefs.PostView }) {
  const editedAt = useEditedAt(post)
  if (!editedAt) return null
  return (
    <span
      className="text-gray-500 dark:text-gray-50"
      title={`Edited ${new Date(editedAt).toLocaleString()}`}
    >
      &nbsp;&middot;&nbsp;
      <PencilIcon
        className="inline h-3 w-3 align-[-1px]"
        aria-hidden="true"
      />{' '}
      edited
    </span>
  )
}
