import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { zonesApi } from '../api/parking'
import { queryKeys } from '../api/queryKeys'
import { reservationsApi } from '../api/reservations'
import { devicesApi } from '../api/resources'
import { mySessionsApi } from '../api/sessions'
import { useAppSelector } from '../store/hooks'
import { driverNotices, staffNotices, type Notice } from '../utils/notices'
import { useNow } from './useNow'

/** Works everything out from data the app already loads, so there is nothing extra to run on the server. */
export function useNotices(): Notice[] {
  const user = useAppSelector((state) => state.auth.user)
  const staff = user?.role === 'ADMIN' || user?.role === 'MANAGER'
  const now = useNow(20_000)
  const every = { refetchInterval: 60_000 }
  const bookings = useQuery({ queryKey: queryKeys.reservations.list(), queryFn: () => reservationsApi.list(), enabled: Boolean(user), ...every }).data
  const stays = useQuery({ queryKey: queryKeys.mySessions.all, queryFn: mySessionsApi.list, enabled: Boolean(user) && !staff, ...every }).data
  const zones = useQuery({ queryKey: queryKeys.zones.list(), queryFn: () => zonesApi.list(), enabled: staff, ...every }).data
  const devices = useQuery({ queryKey: queryKeys.devices.list(), queryFn: () => devicesApi.list(), enabled: staff, ...every }).data
  return useMemo(
    () => (staff ? staffNotices({ zones: zones ?? [], devices: devices ?? [], bookings: bookings ?? [], now }) : driverNotices({ bookings: bookings ?? [], stays: stays ?? [], now })),
    [staff, zones, devices, bookings, stays, now],
  )
}
