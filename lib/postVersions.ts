'use client'

import { useQuery } from '@tanstack/react-query'
import { AppBskyFeedDefs, ComAtprotoRepoStrongRef } from '@atproto/api'
import { useLabelerAgent } from '@/shell/ConfigurationContext'
import { CollectionId } from '@/reports/helpers/subject'
import { parseAtUri, pluralize } from './util'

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
const NO_VERSIONS_ERRORS = new Set([
  // Missing, deleted and blocked posts
  'NotFound',
  // Ozone backends older than 0.16.11 don't proxy getPostVersions
  'MethodNotImplemented',
  'XRPCNotSupported',
])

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
      } catch (e) {
        // Any other failure must surface, or an edited post looks unedited.
        const error = (e as { error?: string } | undefined)?.error
        if (error && NO_VERSIONS_ERRORS.has(error)) return []
        throw e
      }
    },
  })
}

export type VersionReports = {
  counts: Map<string, number>
  isPartial: boolean
}

const MAX_REPORT_PAGES = 5

/**
 * Reports per version CID, read oldest first. Edits only happen shortly after
 * posting, so reports on earlier versions come in the first pages. Past
 * MAX_REPORT_PAGES we stop and mark the counts as partial: what's missing is
 * almost all on the current version.
 */
export function useVersionReports(uri: string | undefined, enabled = true) {
  const labelerAgent = useLabelerAgent()
  return useQuery({
    retry: false,
    enabled: !!uri && enabled,
    queryKey: ['postVersionReports', { uri }],
    queryFn: async (): Promise<VersionReports> => {
      const counts = new Map<string, number>()
      if (!uri) return { counts, isPartial: false }
      let cursor: string | undefined
      for (let page = 0; page < MAX_REPORT_PAGES; page++) {
        const { data } = await labelerAgent.tools.ozone.moderation.queryEvents({
          subject: uri,
          types: ['tools.ozone.moderation.defs#modEventReport'],
          sortDirection: 'asc',
          limit: 100,
          cursor,
        })
        for (const event of data.events) {
          if (!ComAtprotoRepoStrongRef.isMain(event.subject)) continue
          const cid = event.subject.cid
          counts.set(cid, (counts.get(cid) ?? 0) + 1)
        }
        cursor = data.cursor
        if (!cursor) break
      }
      return { counts, isPartial: !!cursor }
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
  reports: VersionReports | undefined,
) {
  return versions
    .slice(0, -1)
    .findLast((version) => getReportCount(reports, version.cid) > 0)?.cid
}

export function getReportCount(
  reports: VersionReports | undefined,
  cid: string,
) {
  return reports?.counts.get(cid) ?? 0
}

/**
 * e.g. "3 reports", or "500+ reports" on the current version when not every
 * report was read.
 */
export function formatReportCount(
  reports: VersionReports | undefined,
  versions: PostVersion[],
  cid: string,
) {
  const count = getReportCount(reports, cid)
  if (reports?.isPartial && cid === versions.at(-1)?.cid) {
    return `${count}+ reports`
  }
  return pluralize(count, 'report')
}
