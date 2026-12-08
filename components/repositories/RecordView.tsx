'use client'
import Link from 'next/link'
import {
  ToolsOzoneModerationGetRecord as GetRecord,
  AppBskyFeedGetPostThread as GetPostThread,
  AppBskyFeedDefs,
  AtUri,
  AppBskyGraphDefs,
} from '@atproto/api'
import {
  ChevronLeftIcon,
  ExclamationCircleIcon,
} from '@heroicons/react/20/solid'
import { Json } from '@/common/Json'
import { parseAtUri } from '@/lib/util'
import { BlobsTable } from './BlobsTable'
import {
  LabelList,
  LabelListEmpty,
  ModerationLabel,
} from '@/common/labels/List'
import { getLabelsForSubject } from '@/common/labels/util'
import { DataField } from '@/common/DataField'
import { ModEventList } from '@/mod-event/EventList'
import { ReviewStateIconLink } from '@/subject/ReviewStateMarker'
import { Dropdown } from '@/common/Dropdown'
import { Tabs, TabView } from '@/common/Tabs'
import { Likes } from '@/common/feeds/Likes'
import { Reposts } from '@/common/feeds/Reposts'
import { Thread } from '@/common/feeds/PostThread'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { CollectionId } from '@/reports/helpers/subject'
import ListAccounts from 'components/list/Accounts'
import { useCopyRecordDetails } from './useCopyRecordDetails'
import { ReportsReceived } from './ReportsReceived'
import {
  isEditedPost,
  PostVersion,
  usePostVersions,
  useVersionReports,
} from '@/lib/postVersions'
import { PostVersionsList } from '@/common/postVersions/PostVersionsList'
import { EditedBadge } from '@/common/postVersions/VersionBadges'
import { EditedAfterReportNotice } from '@/common/postVersions/EditedAfterReportNotice'
import { VersionsUnavailable } from '@/common/postVersions/VersionsUnavailable'

enum Views {
  Details,
  Versions,
  Profiles,
  Thread,
  Blobs,
  ModEvents,
  Likes,
  Reposts,
  ReportsReceived,
}

const TabKeys = {
  details: Views.Details,
  versions: Views.Versions,
  profiles: Views.Profiles,
  thread: Views.Thread,
  blobs: Views.Blobs,
  modevents: Views.ModEvents,
  likes: Views.Likes,
  reposts: Views.Reposts,
  reportee: Views.ReportsReceived,
}

/**
 * Fallback is used when the record is not found
 */
export type RecordFallback = {
  did?: string
  collection?: string
  rkey?: string
  uri?: string
}

export function RecordView({
  record,
  list,
  thread,
  fallback,
  onReport,
  onShowActionPanel,
}: {
  list?: AppBskyGraphDefs.ListView
  record?: GetRecord.OutputSchema
  thread?: GetPostThread.OutputSchema
  fallback?: RecordFallback
  onReport: (uri: string) => void
  onShowActionPanel: (subject: string) => void
}) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const uri = record?.uri || fallback?.uri
  const atUri = uri ? new AtUri(uri) : null
  const did = record?.repo?.did || fallback?.did || ''
  const displayHandle = record?.repo?.handle
    ? `@${record.repo.handle}`
    : 'unknown'
  const isListRecord = atUri?.collection === CollectionId.List
  const { data: versions, isError: versionsFailed } = usePostVersions(uri)
  const isEdited = isEditedPost(versions)
  const { data: reports } = useVersionReports(uri, isEdited)

  const currentView =
    TabKeys[searchParams.get('tab') || 'details'] || TabKeys.details
  const setCurrentView = (view: Views) => {
    const newParams = new URLSearchParams(searchParams)
    const newTab = Object.entries(TabKeys).find(([, v]) => v === view)?.[0]
    newParams.set('tab', newTab || 'details')
    router.push((pathname ?? '') + '?' + newParams.toString())
  }

  const getTabViews = () => {
    const views: TabView<Views>[] = [{ view: Views.Details, label: 'Details' }]
    if (isEdited && versions) {
      views.push({
        view: Views.Versions,
        label: 'Versions',
        sublabel: String(versions.length),
      })
    }
    if (isListRecord) {
      views.push({
        view: Views.Profiles,
        label: 'Profiles',
        sublabel: String(list?.listItemCount || ''),
      })
    }
    if (!!thread) {
      views.push({
        view: Views.Thread,
        label: 'Post Thread',
      })

      if (AppBskyFeedDefs.isThreadViewPost(thread.thread)) {
        views.push(
          {
            view: Views.Likes,
            label: 'Likes',
            sublabel: String(thread.thread.post.likeCount),
          },
          {
            view: Views.Reposts,
            label: 'Reposts',
            sublabel: String(thread.thread.post.repostCount),
          },
        )
      }
    }
    views.push(
      {
        view: Views.Blobs,
        label: 'Blobs',
        sublabel: String(record?.blobs.length || 0),
      },
      { view: Views.ModEvents, label: 'Mod Events' },
    )
    if (uri) {
      views.push({ view: Views.ReportsReceived, label: 'Reports received' })
    }

    return views
  }

  return (
    <div className="flex h-full bg-white dark:bg-slate-900">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="relative z-0 flex flex-1 overflow-hidden">
          <main className="relative z-0 flex-1 overflow-y-auto focus:outline-none xl:order-last">
            <nav
              className="flex items-start px-4 py-3 sm:px-6 lg:px-8"
              aria-label="Breadcrumb"
            >
              <Link
                href={`/repositories/${did}`}
                className="inline-flex items-center space-x-3 text-sm font-medium text-gray-900 dark:text-gray-200"
              >
                <ChevronLeftIcon
                  className="-ml-2 h-5 w-5 text-gray-400"
                  aria-hidden="true"
                />
                <span>{displayHandle}</span>
              </Link>
            </nav>

            <article>
              <Header
                record={record}
                fallback={fallback}
                versions={isEdited ? versions : undefined}
                onShowVersions={() => setCurrentView(Views.Versions)}
                onReport={onReport}
                onShowActionPanel={onShowActionPanel}
              />
              {versionsFailed && (
                <div className="mx-auto mt-4 max-w-5xl px-4 sm:px-6 lg:px-8">
                  <VersionsUnavailable>
                    Couldn&apos;t load this post&apos;s versions, so any earlier
                    versions aren&apos;t shown.
                  </VersionsUnavailable>
                </div>
              )}
              {currentView === Views.Details && isEdited && versions && (
                <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
                  <EditedAfterReportNotice
                    className="mt-4"
                    versions={versions}
                    viewingCid={record?.cid}
                    reports={reports}
                    onSelectVersion={() => setCurrentView(Views.Versions)}
                  />
                </div>
              )}
              <Tabs
                views={getTabViews()}
                currentView={currentView}
                onSetCurrentView={setCurrentView}
                wrap
              />
              {currentView === Views.Details && (
                <Details record={record} fallback={fallback} />
              )}
              {currentView === Views.Versions && isEdited && versions && (
                <PostVersionsList versions={versions} reports={reports} />
              )}
              {currentView === Views.Profiles && uri && (
                <ListAccounts uri={uri} />
              )}
              {currentView === Views.Likes &&
                !!thread &&
                AppBskyFeedDefs.isThreadViewPost(thread?.thread) && (
                  <Likes
                    uri={thread.thread.post.uri}
                    cid={thread.thread.post.cid}
                  />
                )}
              {currentView === Views.Reposts &&
                !!thread &&
                AppBskyFeedDefs.isThreadViewPost(thread?.thread) && (
                  <Reposts
                    uri={thread.thread.post.uri}
                    cid={thread.thread.post.cid}
                  />
                )}
              {currentView === Views.Thread && thread && (
                <Thread thread={thread.thread} />
              )}
              {currentView === Views.Blobs && (
                <BlobsTable authorDid={did} blobs={record?.blobs || []} />
              )}
              {currentView === Views.ModEvents && (
                <div className="flex flex-col mx-auto mt-6 max-w-5xl px-4 sm:px-6 lg:px-8 text-gray-500 dark:text-gray-50 text-sm">
                  <ModEventList subject={uri} />
                </div>
              )}
              {currentView === Views.ReportsReceived && uri && (
                <ReportsReceived uri={uri} />
              )}
            </article>
          </main>
        </div>
      </div>
    </div>
  )
}

function Header({
  record,
  fallback,
  versions,
  onShowVersions,
  onReport,
  onShowActionPanel,
}: {
  record?: GetRecord.OutputSchema
  fallback?: RecordFallback
  /**
   * Set only for posts that were edited.
   */
  versions?: PostVersion[]
  onShowVersions: () => void
  onReport: (uri: string) => void
  onShowActionPanel: (subject: string) => void
}) {
  const collection = record?.uri
    ? (parseAtUri(record.uri)?.collection ?? '')
    : (fallback?.collection ?? '')
  let shortCollection = collection
    .replace('app.bsky.feed.', '')
    .replace('app.bsky.graph.', '')
  if (shortCollection === 'generator') shortCollection = 'feed generator'
  const subjectStatus = record?.moderation?.subjectStatus
  const displayHandle = record?.repo?.handle
    ? `@${record.repo.handle}`
    : 'unknown'
  const uri = record?.uri || fallback?.uri || ''
  const did = record?.repo?.did || fallback?.did || ''

  const copyRecordDetails = useCopyRecordDetails({ record })

  return (
    <div className="flex flex-col sm:flex-row mx-auto space-y-6 sm:space-x-4 sm:space-y-0 max-w-5xl px-4 sm:px-6 lg:px-8">
      <h1 className="flex-1 text-2xl font-bold text-gray-900 dark:text-gray-200">
        {`${shortCollection} record by ${displayHandle}`}{' '}
        {!!subjectStatus && (
          <ReviewStateIconLink
            subjectStatus={subjectStatus}
            className="h-5 w-5 ml-1"
          />
        )}
        {!!versions && (
          <button
            type="button"
            className="ml-2 align-middle"
            onClick={onShowVersions}
          >
            <EditedBadge />
          </button>
        )}
      </h1>
      <div>
        <Dropdown
          className="inline-flex justify-center rounded-md border border-gray-300 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-100 shadow-sm hover:bg-gray-50 dark:hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-pink-500 dark:focus:ring-teal-500 focus:ring-offset-2"
          items={[
            {
              text: `Report ${shortCollection || 'post'}`,
              onClick: () => onReport(uri),
            },
            {
              text: `Report account`,
              onClick: () => onReport(did),
            },
            {
              text: 'Show action panel',
              onClick: () => onShowActionPanel(uri),
            },
            {
              text: 'Copy info',
              onClick: () => copyRecordDetails(),
            },
          ]}
        >
          <ExclamationCircleIcon
            className="-ml-1 mr-2 h-5 w-5 text-gray-400"
            aria-hidden="true"
          />
          <span>Take Action</span>
        </Dropdown>
      </div>
    </div>
  )
}

function Details({
  record,
  fallback,
}: {
  record?: GetRecord.OutputSchema
  fallback?: RecordFallback
}) {
  const { collection, rkey } = record?.uri
    ? (parseAtUri(record.uri) ?? {})
    : (fallback ?? {})
  const did = record?.repo?.did || fallback?.did || ''
  const uri = record?.uri || fallback?.uri || ''
  const value = record?.value || 'No record found'
  const labels = getLabelsForSubject({ record })
  return (
    <div className="mx-auto mt-6 max-w-5xl px-4 sm:px-6 lg:px-8">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-8 sm:grid-cols-2 mb-10">
        {!!record?.value?.['displayName'] && (
          <DataField
            label="Display Name"
            value={`${record.value['displayName']}`}
          />
        )}
        {!!record?.value?.['name'] && (
          <DataField label="Name" value={`${record.value['name']}`} />
        )}
        {!!record?.value?.['description'] && (
          <DataField
            label="Description"
            value={`${record.value['description']}`}
          />
        )}
        {record?.repo.handle && (
          <DataField label="Handle" value={record.repo.handle} showCopyButton>
            <Link
              href={`/repositories/${record.repo.did}`}
              className="underline"
            >
              {record.repo.handle}
            </Link>
          </DataField>
        )}
        {did && (
          <DataField label="DID" value={did} showCopyButton>
            <Link href={`/repositories/${did}`} className="underline">
              {did}
            </Link>
          </DataField>
        )}
        {collection && <DataField label="Collection" value={collection} />}
        <DataField label="Rkey" value={rkey ?? ''} />
        {uri && (
          <DataField
            label="URI"
            value={uri}
            showCopyButton
            shouldTruncateValue
          />
        )}
        {record?.cid && (
          <DataField
            label="CID"
            value={record.cid}
            showCopyButton
            shouldTruncateValue
          />
        )}
        <DataField label="Labels">
          <LabelList>
            {!labels.length && <LabelListEmpty />}
            {labels.map((label) => (
              <ModerationLabel
                label={label}
                key={label.val}
                recordAuthorDid={did}
              />
            ))}
          </LabelList>
        </DataField>
      </dl>
      <Json className="mb-3" label="Contents" value={value} />
    </div>
  )
}
