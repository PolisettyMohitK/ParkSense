import axios from 'axios'
import { TOKEN_KEY } from './client'

const VISION_BASE =
  import.meta.env.VITE_VISION_URL ?? (import.meta.env.DEV ? 'http://localhost:8001' : '/vision')

/** The vision service verifies the same JWT as the API and only serves staff accounts. */
const vision = axios.create({ baseURL: VISION_BASE, timeout: 120000 })
vision.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token?.startsWith('demo.')) config.adapter = async (request) => (await import('../demo/adapter')).demoAdapter(request)
  else if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

/** One measuring job. `result` holds the full report, with the bay layout under `layout`. */
export interface SurveyJob {
  id: string
  status: 'completed' | 'failed' | string
  error?: string | null
  result?: { layout?: unknown } & Record<string, unknown>
}

export const surveyVisionApi = {
  uploadBundle: async (file: File, profile: string) => {
    const form = new FormData()
    form.append('file', file)
    form.append('profile', profile)
    return (await vision.post<SurveyJob>('/surveys', form)).data
  },
  relayout: async (jobId: string, profile: string) => {
    const form = new FormData()
    form.append('profile', profile)
    return (await vision.post<SurveyJob>(`/surveys/${jobId}/layout`, form)).data
  },
}
