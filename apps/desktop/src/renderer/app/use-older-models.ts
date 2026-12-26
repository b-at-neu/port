// The one join of the stored readings and the installed CLI version; a pending or failed query warns about nothing.
import { useIpcQuery } from '@/renderer/data/query'
import { olderModels, type OlderModel } from '@/utils/runtime/models'

export function useOlderModels(): readonly OlderModel[] {
  const readings = useIpcQuery('runtime.modelReadings')
  const preflight = useIpcQuery('runtime.preflight')
  if (readings.status !== 'success' || preflight.status !== 'success') return []
  return olderModels(readings.data, preflight.data)
}
