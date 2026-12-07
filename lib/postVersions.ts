'use client'

import { useQuery } from '@tanstack/react-query'
import { AppBskyFeedDefs, ComAtprotoRepoStrongRef } from '@atproto/api'
import { useLabelerAgent } from '@/shell/ConfigurationContext'
import { CollectionId } from '@/reports/helpers/subject'
import { parseAtUri } from './util'

/**
 * One version of a post, as returned by `app.bsky.feed.getPostVersions`.
 * Counts and viewer state cover only this version's CID. `editedAt` is when
 * this version was indexed, and is absent on the original. `indexedAt` is
 * always the original post's.
 */
export type PostVersion = AppBskyFeedDefs.PostView

/**
 * Versions of a post, oldest first. Resolves to an empty array for non-post
 * records, and to a single version for posts that were never edited.
 *
 * Ozone proxies `getPostVersions` to the AppView with its own credentials, so
 * taken-down posts still resolve.
 */
export function usePostVersions(uri: string | undefined, enabled = true) {
  const labelerAgent = useLabelerAgent()
  const isPost = !!uri && parseAtUri(uri)?.collection === CollectionId.Post
  return useQuery({
    retry: false,
    enabled: isPost && enabled,
    queryKey: ['postVersions', { uri }],
    queryFn: async (): Promise<PostVersion[]> => {
      if (!uri) return []
      try {
        const { data } = await labelerAgent.app.bsky.feed.getPostVersions({
          uri,
        })
        // The AppView returns versions newest first.
        return [...data.versions].reverse()
      } catch {
        // Missing or deleted posts have no versions to show.
        return []
      }
    },
  })
}

/**
 * Number of reports per version CID, from the subject's report events.
 */
export function useReportedCids(uri: string | undefined, enabled = true) {
  const labelerAgent = useLabelerAgent()
  return useQuery({
    retry: false,
    enabled: !!uri && enabled,
    queryKey: ['postVersionReports', { uri }],
    queryFn: async () => {
      const counts = new Map<string, number>()
      if (!uri) return counts
      // Edits only happen shortly after posting, so reports on earlier
      // versions are the oldest and land on the last pages.
      let cursor: string | undefined
      do {
        const { data } = await labelerAgent.tools.ozone.moderation.queryEvents({
          subject: uri,
          types: ['tools.ozone.moderation.defs#modEventReport'],
          limit: 100,
          cursor,
        })
        for (const event of data.events) {
          if (!ComAtprotoRepoStrongRef.isMain(event.subject)) continue
          const cid = event.subject.cid
          counts.set(cid, (counts.get(cid) ?? 0) + 1)
        }
        cursor = data.cursor
      } while (cursor)
      return counts
    },
  })
}

export function isEditedPost(versions: PostVersion[] | undefined) {
  return !!versions && versions.length > 1
}

/**
 * "Original" for the first version, "Edit" or "Edit N" for the rest.
 */
export function getVersionLabel(versions: PostVersion[], index: number) {
  if (index === 0) return 'Original'
  return versions.length > 2 ? `Edit ${index}` : 'Edit'
}

/**
 * The most recent earlier version that was reported, if any.
 */
export function getReportedEarlierVersionCid(
  versions: PostVersion[],
  reportedCids: Map<string, number> | undefined,
) {
  return versions
    .slice(0, -1)
    .findLast((version) => (reportedCids?.get(version.cid) ?? 0) > 0)?.cid
}
