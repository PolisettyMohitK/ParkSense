import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { setCredentials } from '../store/authSlice'
import { demoToken, isDemoToken, type DemoRole } from '../demo/session'
import { connectSocket, disconnectSocket } from '../websocket/socket'

const USER_FOR: Record<DemoRole, number> = { ADMIN: 1, MANAGER: 2, USER: 3 }
const LASTS = 7 * 24 * 60 * 60 * 1000

/** Entering, switching and resetting the demo, which runs entirely in the visitor's browser. */
export function useDemo() {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const token = useAppSelector((state) => state.auth.token)

  const enter = useCallback(
    async (role: DemoRole, to?: string) => {
      const { demoEngine } = await import('../demo/engine')
      const user = demoEngine().user(USER_FOR[role])
      if (!user) return
      disconnectSocket()
      queryClient.clear()
      dispatch(setCredentials({ token: demoToken(user.id), user, expiresInMs: LASTS }))
      connectSocket()
      navigate(to ?? (role === 'USER' ? '/explore' : '/dashboard'))
    },
    [dispatch, navigate, queryClient],
  )

  const reset = useCallback(async () => {
    const { demoEngine } = await import('../demo/engine')
    demoEngine().reset()
    await queryClient.invalidateQueries()
  }, [queryClient])

  return { active: isDemoToken(token), enter, reset }
}
