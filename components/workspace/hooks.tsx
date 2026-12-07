import {
  createCSV,
  downloadCSV,
  escapeCSVValue,
  processFileForWorkspaceImport,
} from '@/lib/csv'
import { getLocalStorageData, setLocalStorageData } from '@/lib/local-storage'
import {
  formatAndBuildBlueSkyAppUrl,
  buildBlueSkyAppUrl,
  isNonNullable,
  pluralize,
} from '@/lib/util'
import { regenerateBatchId } from '@/lib/batchId'
import { useLabelerAgent, useServerConfig } from '@/shell/ConfigurationContext'
import {
  AppBskyEmbedGallery,
  AppBskyEmbedImages,
  AppBskyEmbedRecord,
  AppBskyEmbedRecordWithMedia,
  AppBskyEmbedVideo,
  asPredicate,
  AtUri,
  ToolsOzoneModerationDefs,
  ToolsOzoneTeamDefs,
} from '@atproto/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { toast } from 'react-toastify'
import {
  repairWorkspaceListData,
  WorkspaceListData,
} from './useWorkspaceListData'
import { getProfileFromRepo } from '@/repositories/helpers'

const WORKSPACE_LIST_KEY = 'workspace_list'
const WORKSPACE_LIST_DELIMITER = ','
const WORKSPACE_LIST_QUERY_KEY = 'workspace-list'

// For now, these are just simple string lists stored in the localstorage of the user's browser.
// While the use of react-query might feel like an overkill here, in the future, we may want to
// sync these with server and for that to work we would just swap out the query or mutation fn

export const useWorkspaceList = () => {
  const { data, error, isFetching } = useQuery({
    retry: false,
    queryKey: [WORKSPACE_LIST_QUERY_KEY],
    queryFn: async () => {
      return getWorkspaceList()
    },
  })

  return { data, error, isFetching }
}

export const useWorkspaceAddItemsMutation = () => {
  const queryClient = useQueryClient()
  const labelerAgent = useLabelerAgent()
  const toastId = useRef<number | string | null>(null)
  const mutation = useMutation<string[], unknown, string[], unknown>(
    async (items) => {
      return addToList(items)
    },
    {
      onSuccess: async (allItems, addedItems) => {
        const message = `Attempted to add ${pluralize(
          addedItems.length,
          'subject',
        )}, there are ${pluralize(
          allItems.length,
          'subject',
        )} in your workspace now.`

        if (toastId.current && toast.isActive(toastId.current)) {
          toast.update(toastId.current, {
            render: message,
          })
        } else {
          toastId.current = toast.success(message)
        }

        await repairWorkspaceListData(queryClient, labelerAgent, allItems)
        await queryClient.invalidateQueries({
          queryKey: [WORKSPACE_LIST_QUERY_KEY],
        })
      },
    },
  )

  return mutation
}

export const useWorkspaceRemoveItemsMutation = () => {
  const queryClient = useQueryClient()
  const mutation = useMutation<string[], unknown, string[], unknown>(
    async (items) => {
      return removeFromList(items)
    },
    {
      onSuccess: (_, removedItems) => {
        toast.success(
          `${pluralize(
            removedItems.length,
            'subject',
          )} removed from workspace.`,
        )
        queryClient.invalidateQueries({ queryKey: [WORKSPACE_LIST_QUERY_KEY] })
      },
    },
  )

  return mutation
}

export const useWorkspaceEmptyMutation = () => {
  const queryClient = useQueryClient()
  const mutation = useMutation(
    async () => {
      return emptyList()
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: [WORKSPACE_LIST_QUERY_KEY] })
      },
    },
  )

  return mutation
}

export const WORKSPACE_EXPORT_FIELDS = [
  'did',
  'uri',
  'handle',
  'email',
  'ip',
  'name',
  'labels',
  'tags',
  'bskyUrl',
  'ozoneUrl',
  'createdAt',
  'text',
  'langs',
  'embeds',
  'altText',
]
export const ADMIN_ONLY_WORKSPACE_EXPORT_FIELDS = ['email', 'ip']
const filterExportFields = (fields: string[], isAdmin: boolean) => {
  // There's a slight bit of overhead here but iterating over the original fields
  // Ensure that the order of header and row columns always match
  return WORKSPACE_EXPORT_FIELDS.filter((field) => {
    if (fields.includes(field)) {
      return isAdmin || !ADMIN_ONLY_WORKSPACE_EXPORT_FIELDS.includes(field)
    }
    return false
  })
}

const ifString = (val: unknown): string | undefined =>
  typeof val === 'string' ? val : undefined

/**
 * Build an Ozone URL that opens the quick action panel for a subject
 * @param uri - AT-URI or DID of the subject
 */
const buildOzoneUrl = (uri: string): string => {
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : ''
  return `${baseUrl}/reports?quickOpen=${encodeURIComponent(uri)}`
}

type ExportableObject = {
  did: string
  uri: string
  handle?: string
  email?: string
  ip: string
  name: string
  labels: string
  tags: string | undefined
  bskyUrl: string
  ozoneUrl: string
  relatedRecords?: any[]
  createdAt?: string
  text?: string
  langs?: string
  embeds?: string
  altText?: string
}

const getExportFieldsFromWorkspaceListItem = (
  item: ToolsOzoneModerationDefs.SubjectView,
): ExportableObject => {
  let exportableObject: ExportableObject
  if (item.repo) {
    const { repo } = item
    const profile = getProfileFromRepo(repo.relatedRecords)
    exportableObject = {
      did: repo.did,
      uri: item.subject,
      handle: repo.handle,
      email: repo.email,
      ip: 'Unknown',
      name: profile?.displayName || '',
      tags: repo.moderation.subjectStatus?.tags?.join('|') || 'Unknown',
      bskyUrl: buildBlueSkyAppUrl({ did: repo.did }),
      ozoneUrl: buildOzoneUrl(item.subject),
      // @ts-expect-error - Un-spec'd field returned by PDS
      ip: ifString(repo.ip) ?? 'Unknown',
      labels: repo.labels?.map(({ val }) => val).join('|') || 'Unknown',
      createdAt: ifString(repo.indexedAt) ?? '',
    }
  } else {
    const did = item.subject.startsWith('did:')
      ? item.subject
      : new AtUri(item.subject).host
    const uri = item.subject
    exportableObject = {
      did,
      uri,
      handle: item.status?.subjectRepoHandle,
      relatedRecords: [] as {}[],
      email: 'Unknown',
      ip: 'Unknown',
      labels: 'None',
      name: 'Unknown',
      tags: item.status?.tags?.join('|'),
      bskyUrl: buildBlueSkyAppUrl({ did }),
      ozoneUrl: buildOzoneUrl(uri),
    }
  }

  if (item.record) {
    try {
      const record = new AtUri(item.record.uri)
      const recordData = {
        uri: item.record.uri,
        tags:
          item.record.moderation.subjectStatus?.tags?.join('|') || 'Unknown',
        labels:
          item.record.labels?.map(({ val }) => val).join('|') || 'Unknown',
        text: ifString(item.record.value.text) ?? '',
        altText: getEmbedAltText(item.record.value.embed),
        langs: Array.isArray(item.record.value.langs)
          ? item.record.value.langs.join('|')
          : '',
        createdAt:
          ifString(item.record.value.createdAt || item.record.indexedAt) ?? '',
        embeds: item.record.value.embed
          ? getEmbedValues(item.record.value.embed)
          : '',
        bskyUrl: formatAndBuildBlueSkyAppUrl({
          did: record.host,
          collection: record.collection,
          rkey: record.rkey,
        }),
        ozoneUrl: buildOzoneUrl(item.record.uri),
      }
      exportableObject = {
        ...exportableObject,
        ...recordData,
      }
    } catch (e) {
      console.error('Error processing record for export:', e)
    }
  }

  return exportableObject
}

const getEmbedAltText = (embed: unknown): string => {
  if (asPredicate(AppBskyEmbedImages.validateMain)(embed)) {
    return embed.images
      .map(({ alt }) => alt)
      .filter(Boolean)
      .join('\n')
  }
  if (asPredicate(AppBskyEmbedGallery.validateMain)(embed)) {
    return embed.items
      .filter(AppBskyEmbedGallery.isImage)
      .map(({ alt }) => alt)
      .filter(Boolean)
      .join('\n')
  }
  if (asPredicate(AppBskyEmbedVideo.validateMain)(embed)) {
    return embed.alt ?? ''
  }
  if (asPredicate(AppBskyEmbedRecordWithMedia.validateMain)(embed)) {
    return getEmbedAltText(embed.media)
  }
  return ''
}

const getEmbedValues = (embed: unknown): string => {
  if (asPredicate(AppBskyEmbedImages.validateMain)(embed)) {
    return embed.images
      .map(({ image }) => {
        return image.ref.toString()
      })
      .join('|')
  }
  if (asPredicate(AppBskyEmbedGallery.validateMain)(embed)) {
    return embed.items
      .filter(AppBskyEmbedGallery.isImage)
      .map(({ image }) => image.ref.toString())
      .join('|')
  }
  if (asPredicate(AppBskyEmbedRecord.validateMain)(embed)) {
    return embed.record.uri
  }
  return ''
}

export const useWorkspaceExport = () => {
  const { role } = useServerConfig()
  const isAdmin = role === ToolsOzoneTeamDefs.ROLEADMIN
  const headers = isAdmin
    ? WORKSPACE_EXPORT_FIELDS
    : WORKSPACE_EXPORT_FIELDS.filter(
        (field) => !ADMIN_ONLY_WORKSPACE_EXPORT_FIELDS.includes(field),
      )

  const [selectedColumns, setSelectedColumns] = useState(headers)
  const [filename, setFilename] = useState(`workspace-export`)

  const mutation = useMutation({
    mutationFn: async (items: WorkspaceListData) => {
      const exportHeaders = filterExportFields(selectedColumns, isAdmin)
      downloadCSV(
        createCSV({
          filename,
          headers: exportHeaders,
          lines: Object.values(items)
            .filter(isNonNullable)
            .map((item) => {
              const exportFields = getExportFieldsFromWorkspaceListItem(item)
              return exportHeaders
                .map((header) => escapeCSVValue(exportFields[header] ?? ''))
                .join(',')
            }),
        }),
      )
    },
  })

  return {
    headers,
    selectedColumns,
    setSelectedColumns,
    filename,
    setFilename,
    ...mutation,
  }
}

export const useWorkspaceImport = () => {
  const { mutateAsync: addToWorkspace } = useWorkspaceAddItemsMutation()

  const importFromFiles = async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return
    try {
      const results = await Promise.all(
        acceptedFiles.map((file) => processFileForWorkspaceImport(file)),
      )
      const items = results.flat()
      await addToWorkspace(items)
    } catch (error) {
      toast.error(
        `Failed to import items to workspace. ${(error as Error).message}`,
      )
    }
  }

  return { importFromFiles }
}

export const getWorkspaceList = (): string[] => {
  const list = getLocalStorageData<string>(WORKSPACE_LIST_KEY)
  if (!list) return []
  return list.split(WORKSPACE_LIST_DELIMITER)
}

const addToList = (items: string[]) => {
  const list = getWorkspaceList()
  const newList = [...new Set([...list, ...items])]
  setLocalStorageData(
    WORKSPACE_LIST_KEY,
    newList.join(WORKSPACE_LIST_DELIMITER),
  )
  return newList
}

const removeFromList = (items: string[]) => {
  const list = getWorkspaceList()
  const newList = list.filter((item) => !items.includes(item))
  setLocalStorageData(
    WORKSPACE_LIST_KEY,
    newList.join(WORKSPACE_LIST_DELIMITER),
  )
  return newList
}

const emptyList = () => {
  setLocalStorageData(WORKSPACE_LIST_KEY, null)
  // Clearing workspace needs to regenerate Batch ID to avoid accidental duplicate batch ids
  regenerateBatchId()
  return []
}
