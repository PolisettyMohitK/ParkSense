import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios'
import { TOKEN_KEY } from '../api/client'
import { DemoError, demoEngine } from './engine'
import { demoUserId } from './session'

function readBody(data: unknown): Record<string, unknown> {
  if (!data) return {}
  if (typeof data === 'string') return JSON.parse(data) as Record<string, unknown>
  if (data instanceof FormData) return Object.fromEntries(data.entries())
  return data as Record<string, unknown>
}

/** Answers the app's API calls from the in-browser engine, with the same shapes and error format as the server. */
export async function demoAdapter(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  // A short pause keeps loading states honest without making anyone wait.
  await new Promise((resolve) => setTimeout(resolve, config.method === 'get' ? 40 : 160))
  const respond = (status: number, data: unknown): AxiosResponse => ({
    status, data, statusText: '', headers: new AxiosHeaders({ 'content-type': 'application/json' }), config,
  })
  const path = (config.url ?? '').replace(/^\/?api/, '')
  try {
    const data = demoEngine().handle({
      method: config.method ?? 'get', path, params: (config.params ?? {}) as Record<string, unknown>, body: readBody(config.data),
      userId: demoUserId(localStorage.getItem(TOKEN_KEY)),
    })
    return respond(200, data)
  } catch (error) {
    if (!(error instanceof DemoError)) throw error
    const response = respond(error.status, { timestamp: new Date().toISOString(), status: error.status, error: 'Demo', message: error.message, path })
    throw new AxiosError(error.message, String(error.status), config, null, response)
  }
}
