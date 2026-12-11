import { useConfigurationContext } from '@/shell/ConfigurationContext'
import { ToolsOzoneTeamDefs } from '@atproto/api'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getReportClosureReasons } from './reportClosureReasons'
import {
  parseReportClosureConfig,
  type ReportClosureConfig,
} from './reportClosureConfig'

const REPORT_CLOSURE_SETTING_KEY = 'tools.ozone.setting.reportClosure'

const reportClosureQueryKey = (did: string, viewer?: string) =>
  [REPORT_CLOSURE_SETTING_KEY, did, viewer] as const

export function useReportClosureSettings() {
  const { config, labelerAgent } = useConfigurationContext()
  const queryKey = reportClosureQueryKey(config.did, labelerAgent.did)
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const { data } = await labelerAgent.tools.ozone.setting.listOptions(
        { scope: 'instance', keys: [REPORT_CLOSURE_SETTING_KEY] },
        { signal },
      )
      const setting = data.options.find(
        (option) => option.key === REPORT_CLOSURE_SETTING_KEY,
      )
      return setting ? parseReportClosureConfig(setting.value) : null
    },
    retry: false,
  })
  const reasons = query.isSuccess
    ? getReportClosureReasons(
        query.data?.global['no-actioned']?.excludedReportTypes,
        config.labeler?.reasonTypes,
      )
    : undefined
  return {
    ...query,
    excludedReasons: reasons?.excludedReasons,
    eligibleActionedReasons: reasons?.eligibleActionedReasons ?? [],
    eligibleNoActionReasons: reasons?.eligibleNoActionReasons ?? [],
  }
}

export function useSaveReportClosureSettings() {
  const { config, labelerAgent } = useConfigurationContext()
  const client = useQueryClient()
  const queryKey = reportClosureQueryKey(config.did, labelerAgent.did)

  return useMutation({
    mutationFn: async (value: ReportClosureConfig | null) => {
      if (value === null) {
        await labelerAgent.tools.ozone.setting.removeOptions({
          keys: [REPORT_CLOSURE_SETTING_KEY],
          scope: 'instance',
        })
      } else {
        await labelerAgent.tools.ozone.setting.upsertOption({
          key: REPORT_CLOSURE_SETTING_KEY,
          scope: 'instance',
          managerRole: ToolsOzoneTeamDefs.ROLEADMIN,
          value,
        })
      }
      return value
    },
    onSuccess: (value) => {
      client.setQueryData(queryKey, value)
      void client.invalidateQueries({ queryKey })
    },
  })
}
