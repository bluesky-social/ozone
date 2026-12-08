import { useQuery } from '@tanstack/react-query'
import {
  AppBskyFeedDefs,
  ToolsOzoneModerationDefs,
  AppBskyActorDefs,
  ChatBskyModerationDefs,
  ComAtprotoLabelDefs,
  asPredicate,
  AppBskyActorStatus,
} from '@atproto/api'
import { buildBlueSkyAppUrl, parseAtUri, pluralize } from '@/lib/util'
import { PostAsCard } from './posts/PostsFeed'
import Link from 'next/link'
import { LoadingDense, displayError, LoadingFailedDense } from './Loader'
import { CollectionId } from '@/reports/helpers/subject'
import { ListRecordCard } from 'components/list/RecordCard'
import { FeedGeneratorRecordCard } from './feeds/RecordCard'
import { ProfileAvatar } from '@/repositories/ProfileAvatar'
import {
  FolderMinusIcon,
  FolderPlusIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/solid'
import { StarterPackRecordCard } from './starterpacks/RecordCard'
import { ProfileStatusCard } from './profileStatus/ProfileStatusCard'
import { ConvoCard, ConvoCardView } from '@/dms/ConvoCard'
import { MessageContext } from '@/dms/MessageContext'
import { useLabelerAgent } from '@/shell/ConfigurationContext'
import {
  getProfileFromRepo,
  isValidRepoViewDetailed,
} from '@/repositories/helpers'
import {
  useWorkspaceAddItemsMutation,
  useWorkspaceList,
  useWorkspaceRemoveItemsMutation,
} from '@/workspace/hooks'

import { useState, type JSX } from 'react'
import { VerificationBadge } from 'components/verification/Badge'
import { RecordWithSnapshots } from './snapshots/RecordWithSnapshots'
import {
  isEditedPost,
  usePostVersions,
  useVersionReports,
} from '@/lib/postVersions'
import { PostVersionsIndicator } from './postVersions/PostVersionsIndicator'
import { EditedAfterReportNotice } from './postVersions/EditedAfterReportNotice'
import { VersionsUnavailable } from './postVersions/VersionsUnavailable'
import { ProfileLinkCard } from './profileLinks/ProfileLinkCard'
import { SiteStandardDocument } from './externalRecords/SiteStandardDocument'
import { SiteStandardPublication } from './externalRecords/SiteStandardPublication'
import { SocialGrainGallery } from './externalRecords/SocialGrainGallery'
import { SocialGrainPhoto } from './externalRecords/SocialGrainPhoto'
import { PlaceStreamLivestream } from './externalRecords/PlaceStreamLivestream'
import { ExternalRecordEnhancedView } from './externalRecords/ExternalRecordEnhancedView'
import type { SimpleRecordProps } from './externalRecords/SimpleRecord'

export function RecordCard(props: {
  uri: string
  showLabels?: boolean
  isAuthorDeactivated?: boolean
  isAuthorTakendown?: boolean
}) {
  const {
    uri,
    showLabels = false,
    isAuthorDeactivated,
    isAuthorTakendown,
  } = props
  const parsed = parseAtUri(uri)
  if (!parsed) {
    return null
  }
  if (parsed.collection === CollectionId.Post) {
    return (
      <PostCard
        uri={uri}
        showLabels={showLabels}
        isAuthorTakendown={isAuthorTakendown}
        isAuthorDeactivated={isAuthorDeactivated}
      />
    )
  }
  if (parsed.collection === CollectionId.FeedGenerator) {
    return <FeedGeneratorRecordCard uri={uri} />
  }
  if (parsed.collection === CollectionId.List) {
    return <ListRecordCard uri={uri} />
  }
  if (parsed.collection === CollectionId.StarterPack) {
    return <StarterPackRecordCard uri={uri} />
  }
  if (parsed.collection === CollectionId.ProfileLink) {
    return (
      <RecordWithSnapshots key={uri} uri={uri} className="pl-0">
        {(snapshot) => (
          <div className="space-y-3">
            {snapshot ? (
              <ProfileLinkCard value={snapshot.value} />
            ) : (
              <BaseRecordCard
                uri={uri}
                renderRecord={(record) => (
                  <ProfileLinkCard value={record.value} />
                )}
              />
            )}
            <RepoCard did={parsed.did} />
          </div>
        )}
      </RecordWithSnapshots>
    )
  }
  const ExternalRecord = ExternalRecordSimpleRenderers.get(
    parsed.collection ?? '',
  )
  if (ExternalRecord) {
    return (
      <ExternalRecordCard
        key={uri}
        uri={uri}
        authorDid={parsed.did}
        collection={parsed.collection ?? ''}
        Renderer={ExternalRecord}
      />
    )
  }
  if (parsed.collection === CollectionId.Convo) {
    return (
      <RecordWithSnapshots uri={uri} className="pl-0">
        {(selectedSnapshot) => {
          if (selectedSnapshot) {
            return (
              <ConvoCardView
                convoId={parsed.rkey ?? ''}
                convo={
                  selectedSnapshot.value as unknown as ChatBskyModerationDefs.ConvoView
                }
              />
            )
          }
          return <ConvoCard uri={uri} />
        }}
      </RecordWithSnapshots>
    )
  }
  if (parsed.collection === CollectionId.Message) {
    if (!parsed.rkey) return null
    return (
      <MessageContext
        key={uri}
        subject={{ did: parsed.did, messageId: parsed.rkey }}
      />
    )
  }
  if (parsed.collection === CollectionId.ProfileStatus) {
    return (
      <RecordWithSnapshots uri={uri} className="pl-0">
        {(selectedSnapshot) => (
          <BaseRecordCard
            uri={uri}
            fallbackRecord={
              selectedSnapshot
                ? (selectedSnapshot as unknown as ToolsOzoneModerationDefs.RecordViewDetail)
                : undefined
            }
            renderRecord={(record) => {
              const value = selectedSnapshot
                ? (selectedSnapshot.value as unknown as AppBskyActorStatus.Main)
                : (record.value as unknown as AppBskyActorStatus.Main)

              return (
                <>
                  <RepoCard did={parsed.did} />
                  <ProfileStatusCard value={value} authorDid={parsed.did} />
                </>
              )
            }}
          />
        )}
      </RecordWithSnapshots>
    )
  }
  if (parsed?.collection === CollectionId.Profile) {
    return (
      <RecordWithSnapshots uri={uri}>
        {(selectedSnapshot) => {
          const snapshotProfile = selectedSnapshot?.ozoneValue?.handle
            ? (selectedSnapshot.ozoneValue as unknown as AppBskyActorDefs.ProfileViewDetailed)
            : undefined
          if (snapshotProfile) {
            return <RepoCardView did={parsed.did} profile={snapshotProfile} />
          }
          return (
            <BaseRecordCard
              uri={uri}
              renderRecord={(_record) => <RepoCard did={parsed.did} />}
            />
          )
        }}
      </RecordWithSnapshots>
    )
  }
  return (
    <BaseRecordCard
      uri={uri}
      renderRecord={(record) => (
        <GenericRecordCard {...{ did: parsed?.did, record }} />
      )}
    />
  )
}

const isValidSelfLabels = asPredicate(ComAtprotoLabelDefs.validateSelfLabels)

function PostCard({
  uri,
  showLabels,
  isAuthorTakendown,
  isAuthorDeactivated,
}: {
  uri: string
  showLabels?: boolean
  isAuthorTakendown?: boolean
  isAuthorDeactivated?: boolean
}) {
  const labelerAgent = useLabelerAgent()
  const { error, data } = useQuery({
    retry: false,
    queryKey: ['postCard', { uri }],
    queryFn: async () => {
      const { data: post } = await labelerAgent.app.bsky.feed.getPostThread({
        uri,
        depth: 0,
      })
      return post
    },
  })

  /*
   * Only look up versions for edited posts, so a page of report cards doesn't
   * make a request per post. Taken-down posts fail getPostThread, but
   * getPostVersions still returns them through Ozone.
   */
  const mayBeEdited =
    !!error ||
    (AppBskyFeedDefs.isThreadViewPost(data?.thread) &&
      !!data.thread.post.editedAt)
  const { data: versions, isError: versionsFailed } = usePostVersions(
    uri,
    mayBeEdited,
  )
  const isEdited = isEditedPost(versions)
  const { data: reports } = useVersionReports(uri, isEdited)
  const [selectedCid, setSelectedCid] = useState<string>()
  const viewingVersion = isEdited
    ? (versions?.find((v) => v.cid === selectedCid) ?? versions?.at(-1))
    : undefined
  const versionsIndicator =
    isEdited && versions ? (
      <PostVersionsIndicator
        versions={versions}
        viewingCid={viewingVersion?.cid}
        reports={reports}
        onSelectVersion={setSelectedCid}
      />
    ) : undefined
  const editedNotice =
    isEdited && versions ? (
      <EditedAfterReportNotice
        className="mb-2"
        versions={versions}
        viewingCid={viewingVersion?.cid}
        reports={reports}
        onSelectVersion={setSelectedCid}
      />
    ) : null

  if (error) {
    // Temp fallback for taken-down posts, re: TODO above
    return (
      <RecordWithSnapshots
        uri={uri}
        extraControls={
          versionsFailed ? (
            <VersionsUnavailable>
              Couldn&apos;t load post versions
            </VersionsUnavailable>
          ) : (
            versionsIndicator
          )
        }
      >
        {(selectedSnapshot) => {
          if (selectedSnapshot?.ozoneValue?.thread?.post) {
            return (
              <PostAsCard
                dense
                showLabels={showLabels}
                parent={selectedSnapshot.ozoneValue.thread.parent}
                item={{ post: selectedSnapshot.ozoneValue.thread.post }}
                isAuthorTakendown={isAuthorTakendown}
                isAuthorDeactivated={isAuthorDeactivated}
                controls={['like', 'repost', 'workspace']}
              />
            )
          }
          if (selectedSnapshot?.value) {
            return (
              <GenericRecordCard
                record={
                  selectedSnapshot.value as unknown as ToolsOzoneModerationDefs.RecordViewDetail
                }
              />
            )
          }
          if (viewingVersion) {
            return (
              <>
                {editedNotice}
                <PostAsCard
                  dense
                  showLabels={showLabels}
                  item={{ post: viewingVersion }}
                  isAuthorTakendown={isAuthorTakendown}
                  isAuthorDeactivated={isAuthorDeactivated}
                  controls={['like', 'repost', 'workspace']}
                />
              </>
            )
          }
          return (
            <LoadingFailedDense
              className="text-gray-600 mb-2"
              error={error}
              noPadding
            />
          )
        }}
      </RecordWithSnapshots>
    )
  }

  // When the author of the post blocks the viewer, getPostThread won't return the necessary properties
  // to build the post view so we manually build the post view from the raw record data
  if (AppBskyFeedDefs.isBlockedPost(data?.thread)) {
    return (
      <BaseRecordCard
        uri={uri}
        renderRecord={(record) => {
          const author = getProfileFromRepo(record.repo.relatedRecords)
          const selfLabels = isValidSelfLabels(record.value?.labels)
            ? record.value.labels.values
            : []
          const labels = selfLabels.map(({ val }) => ({
            val,
            uri: record.uri,
            src: record.repo.did,
            cts: new Date(0).toISOString(),
          }))
          return (
            <PostAsCard
              dense
              controls={[]}
              item={{
                post: {
                  author: {
                    did: record.repo.did,
                    handle: record.repo.handle,
                    ...author,
                    avatar: undefined,
                    labels: [],
                    $type: 'app.bsky.actor.defs#profileViewBasic',
                  },
                  labels,
                  uri: record.uri,
                  cid: record.cid,
                  record: record.value,
                  indexedAt: new Date(0).toISOString(),
                },
              }}
            />
          )
        }}
      />
    )
  }

  if (!data || !AppBskyFeedDefs.isThreadViewPost(data.thread)) {
    return null
  }

  const thread = data.thread

  return (
    <RecordWithSnapshots
      uri={uri}
      extraControls={
        versionsFailed && thread.post.editedAt ? (
          <VersionsUnavailable>
            Edited &middot; couldn&apos;t load versions
          </VersionsUnavailable>
        ) : (
          versionsIndicator
        )
      }
    >
      {(selectedSnapshot) => {
        // If a snapshot is selected, modify the post data to show the snapshot
        const postItem = selectedSnapshot
          ? {
              post: {
                ...thread.post,
                cid: selectedSnapshot.cid,
                record: selectedSnapshot.value,
              },
            }
          : {
              // A version's counts cover only its own CID, so the current
              // version comes from the thread for the post's full counts.
              post:
                viewingVersion && viewingVersion.cid !== thread.post.cid
                  ? viewingVersion
                  : thread.post,
            }

        return (
          <>
            {!selectedSnapshot && editedNotice}
            <PostAsCard
              dense
              showLabels={showLabels}
              parent={thread.parent}
              item={postItem}
              isAuthorTakendown={isAuthorTakendown}
              isAuthorDeactivated={isAuthorDeactivated}
              className="p-2 rounded-sm"
              controls={['like', 'repost', 'workspace']}
            />
          </>
        )
      }}
    </RecordWithSnapshots>
  )
}

function useRecordCardQuery(uri: string) {
  const labelerAgent = useLabelerAgent()
  return useQuery({
    retry: false,
    queryKey: ['recordCard', { uri }],
    queryFn: async () => {
      const { data } = await labelerAgent.tools.ozone.moderation.getRecord({
        uri,
      })
      return data
    },
  })
}

const ExternalRecordSimpleRenderers = new Map<
  string,
  (props: SimpleRecordProps) => JSX.Element
>([
  [CollectionId.SiteStandardDocument, SiteStandardDocument],
  [CollectionId.SiteStandardPublication, SiteStandardPublication],
  [CollectionId.SocialGrainGallery, SocialGrainGallery],
  [CollectionId.SocialGrainPhoto, SocialGrainPhoto],
  [CollectionId.PlaceStreamLivestream, PlaceStreamLivestream],
])

// Collections that get Appview context. Standalone photos stay simple-only.
const ExternalRecordEnhancedViewCollections = new Set<string>([
  CollectionId.SiteStandardDocument,
  CollectionId.SiteStandardPublication,
  CollectionId.SocialGrainGallery,
  CollectionId.PlaceStreamLivestream,
])

function ExternalRecordCard({
  uri,
  authorDid,
  collection,
  Renderer,
}: {
  uri: string
  authorDid: string
  collection: string
  Renderer: (props: SimpleRecordProps) => JSX.Element
}) {
  const { data: record, error } = useRecordCardQuery(uri)

  return (
    <RecordWithSnapshots uri={uri} className="pl-0">
      {(snapshot) => {
        const selected = snapshot ?? (error ? undefined : record)
        // Keep current moderation labels when viewing historical content. If the
        // record was deleted, use any labels retained with the archived view.
        const labels = record?.labels ?? snapshot?.ozoneValue?.labels
        const labelValues = Array.isArray(labels)
          ? labels
              .filter(
                (label) => label && typeof label.val === 'string' && !label.neg,
              )
              .map(({ val }) => val)
          : []
        return (
          <>
            <RepoCard did={authorDid} />
            {selected &&
              ExternalRecordEnhancedViewCollections.has(collection) && (
                <ExternalRecordEnhancedView
                  uri={uri}
                  cid={selected.cid}
                  value={selected.value}
                  labels={labelValues}
                  collection={collection}
                  isSnapshot={!!snapshot}
                />
              )}
            {selected ? (
              <Renderer
                uri={uri}
                cid={selected.cid}
                value={selected.value}
                authorDid={authorDid}
                labels={labelValues}
              />
            ) : error ? (
              <LoadingFailedDense
                className="text-gray-600 mb-2"
                error={error}
                noPadding
              />
            ) : (
              <LoadingDense />
            )}
          </>
        )
      }}
    </RecordWithSnapshots>
  )
}

function BaseRecordCard({
  uri,
  renderRecord,
  fallbackRecord,
}: {
  uri: string
  renderRecord: (
    record: ToolsOzoneModerationDefs.RecordViewDetail,
  ) => JSX.Element
  fallbackRecord?: ToolsOzoneModerationDefs.RecordViewDetail
}) {
  const { data: record, error } = useRecordCardQuery(uri)
  if (error) {
    // If we have a fallback record (e.g., from snapshot), use it instead of showing error
    if (fallbackRecord) {
      return renderRecord(fallbackRecord)
    }
    return (
      <LoadingFailedDense
        className="text-gray-600 mb-2"
        error={error}
        noPadding
      />
    )
  }
  if (!record) {
    return <LoadingDense />
  }

  return renderRecord(record)
}

function GenericRecordCard({
  record,
  did,
}: {
  record: ToolsOzoneModerationDefs.RecordViewDetail
  did?: string
}) {
  return (
    <>
      {did && <RepoCard did={did} />}
      <pre className="text-xs overflow-auto max-h-36">
        {JSON.stringify(record, null, 2)}
      </pre>
    </>
  )
}

const useRepoAndProfile = ({ did }: { did: string }) => {
  const labelerAgent = useLabelerAgent()

  return useQuery({
    retry: false,
    queryKey: ['repoCard', { did }],
    queryFn: async () => {
      const getRepo = async () => {
        const { data: repo } =
          await labelerAgent.tools.ozone.moderation.getRepo({
            did,
          })
        return repo
      }
      const getProfile = async () => {
        try {
          const { data: profile } =
            await labelerAgent.app.bsky.actor.getProfile({
              actor: did,
            })
          return profile
        } catch (err) {
          if (err?.['status'] === 400) {
            return undefined
          }
          throw err
        }
      }
      const [repo, profile] = await Promise.all([getRepo(), getProfile()])
      return { repo, profile }
    },
  })
}

export function InlineRepo(props: { did: string }) {
  const { did } = props
  const {
    data: { repo, profile } = {},
    error,
    isLoading,
  } = useRepoAndProfile({ did })

  // Since this is meant to be inline, we are not bothering with nice loading states for now
  // Feel free to add this in the future as needed.
  if (error) {
    return <span className="text-red-500">{displayError(error)}</span>
  }

  if (isLoading || !repo) return null

  return (
    <div className="flex">
      <div className="flex-shrink-0 mr-1">
        <ProfileAvatar
          {...{ profile, repo }}
          className="h-4 w-4 rounded-full"
        />
      </div>
      <Link href={`/repositories/${repo.did}`} className="hover:underline mr-1">
        {profile?.displayName ? (
          <>
            <span className="font-bold">{profile.displayName}</span>
            <span className="ml-1">@{repo.handle}</span>
          </>
        ) : (
          <span className="font-bold">@{repo.handle}</span>
        )}
      </Link>
    </div>
  )
}

const AssociatedProfileIcon = ({
  profile,
}: {
  profile?: AppBskyActorDefs.ProfileViewDetailed
}) => {
  let title = ''

  if (profile?.associated?.labeler) {
    title = 'Labeler service'
  }
  if (profile?.associated?.feedgens) {
    title = 'Feed Generator'
  }
  if (profile?.associated?.lists) {
    title = 'List'
  }

  if (!title) return null
  return (
    <ShieldCheckIcon
      title={`This account is associated with ${title}. Please be cautious when moderating this account`}
      className="h-6 w-6 text-indigo-800 dark:text-teal-600"
    />
  )
}

// Based on PostAsCard header
export function RepoCard(props: { did: string }) {
  const { did } = props
  const { data: { repo, profile } = {}, error } = useRepoAndProfile({ did })

  if (error) {
    const profileUri = `at://${did}/app.bsky.actor.profile/self`
    return (
      <RecordWithSnapshots uri={profileUri}>
        {(selectedSnapshot) => {
          const snapshotProfile = selectedSnapshot?.ozoneValue?.handle
            ? (selectedSnapshot.ozoneValue as unknown as AppBskyActorDefs.ProfileViewDetailed)
            : undefined
          if (snapshotProfile) {
            return <RepoCardView did={did} profile={snapshotProfile} />
          }
          return (
            <LoadingFailedDense
              className="text-gray-600 mb-2"
              noPadding
              error={error}
            />
          )
        }}
      </RecordWithSnapshots>
    )
  }
  if (!repo) {
    return <LoadingDense />
  }

  return <RepoCardView {...{ did, repo, profile }} />
}

export const RepoCardView = ({
  did,
  repo,
  profile,
}: {
  did: string
  repo?: ToolsOzoneModerationDefs.RepoViewDetail
  profile?: AppBskyActorDefs.ProfileViewDetailed
}) => {
  const { data: workspaceList } = useWorkspaceList()
  const { mutate: addToWorkspace } = useWorkspaceAddItemsMutation()
  const { mutate: removeFromWorkspace } = useWorkspaceRemoveItemsMutation()
  const isInWorkspace = workspaceList?.includes(did)
  const isRepoView = isValidRepoViewDetailed(repo)
  const takendown = isRepoView && !!repo?.moderation.subjectStatus?.takendown

  return (
    <div className="bg-white dark:bg-slate-800 p-2 rounded-sm">
      <div className="flex w-full space-x-4">
        <div className="flex-shrink-0">
          <ProfileAvatar
            profile={profile}
            repo={repo}
            className="h-6 w-6 rounded-full"
          />

          <AssociatedProfileIcon profile={profile} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-gray-900 dark:text-gray-200">
            <Link
              href={`/repositories/${did}`}
              className="hover:underline text-gray-500 dark:text-gray-50"
            >
              {profile ? (
                <>
                  <span className="font-bold">{profile.displayName}</span>
                  <span
                    className="ml-1 text-gray-500 dark:text-gray-50"
                    title={`@${repo?.handle || profile.handle || did}`}
                  >
                    @{repo?.handle || profile.handle || did}
                  </span>
                  <VerificationBadge
                    className="ml-0.5"
                    size="sm"
                    profile={profile}
                  />
                </>
              ) : (
                <span className="font-bold">@{repo?.handle || did}</span>
              )}
            </Link>{' '}
            &nbsp;&middot;&nbsp;
            <a
              href={buildBlueSkyAppUrl({ did })}
              target="_blank"
              rel="noreferrer"
            >
              Peek
            </a>
          </p>
          {profile?.description && (
            <p className="text-gray-500 dark:text-gray-50 break-words">
              {profile.description}
            </p>
          )}
          {!!profile && (
            <div className="flex flex-row items-center gap-2">
              <Link
                href={`/repositories/${did}?tab=followers`}
                className="flex gap-1 items-center rounded-md pt-2 pb-1 text-gray-500 dark:text-gray-50 underline hover:underline cursor-pointer"
              >
                <span className="text-sm">
                  {pluralize(profile?.followersCount || 0, 'follower')}
                </span>
              </Link>
              <Link
                href={`/repositories/${did}?tab=follows`}
                className="flex gap-1 items-center rounded-md pt-2 pb-1 text-gray-500 dark:text-gray-50 underline hover:underline cursor-pointer"
              >
                <span className="text-sm">
                  {pluralize(profile?.followsCount || 0, 'follow')}
                </span>
              </Link>
              <Link
                href={`/repositories/${did}?tab=posts`}
                className="flex gap-1 items-center rounded-md pt-2 pb-1 text-gray-500 dark:text-gray-50 underline hover:underline cursor-pointer"
              >
                <span className="text-sm">
                  {pluralize(profile?.postsCount || 0, 'post')}
                </span>
              </Link>
              {isInWorkspace ? (
                <button
                  type="button"
                  className="flex gap-1 items-center rounded-md pt-2 pb-1 text-gray-500 dark:text-gray-50 hover:underline cursor-pointer"
                  onClick={() => removeFromWorkspace([did])}
                >
                  <FolderMinusIcon className="w-4 h-4" />
                  <span className="text-sm">Remove from workspace</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="flex gap-1 items-center rounded-md pt-2 pb-1 text-gray-500 dark:text-gray-50 hover:underline cursor-pointer"
                  onClick={() => addToWorkspace([did])}
                >
                  <FolderPlusIcon className="w-4 h-4" />
                  <span className="text-sm">Add to workspace</span>
                </button>
              )}
            </div>
          )}
          {takendown && (
            <p className="pt-1 pb-1">
              <LoadingFailedDense
                className="inline-block font-normal text-gray-600 dark:text-gray-100"
                error="Account taken down"
                noPadding
              />
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
