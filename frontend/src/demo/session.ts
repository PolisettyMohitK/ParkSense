import { TOKEN_KEY } from '../api/client'

/**
 * Demo mode runs the whole product inside the browser: same screens, same rules, sample data, no
 * server. It is chosen by the token alone, so signing in with a real account always wins.
 */
const PREFIX = 'demo.'

export type DemoRole = 'USER' | 'MANAGER' | 'ADMIN'

export const demoToken = (userId: number) => `${PREFIX}${userId}`

export function isDemoToken(token: string | null | undefined): boolean {
  return typeof token === 'string' && token.startsWith(PREFIX)
}

export function isDemoSession(): boolean {
  try {
    return isDemoToken(localStorage.getItem(TOKEN_KEY))
  } catch {
    return false
  }
}

export function demoUserId(token: string | null | undefined): number | null {
  if (!isDemoToken(token)) return null
  const id = Number(String(token).slice(PREFIX.length))
  return Number.isInteger(id) && id > 0 ? id : null
}
