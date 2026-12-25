import { useState } from 'react'
import { Button } from '@mui/material'
import DirectionsCarRoundedIcon from '@mui/icons-material/DirectionsCarRounded'
import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded'
import { useDemo } from '../hooks/useDemo'
import type { DemoRole } from '../demo/session'

/** Two ways in without an account. The primary one is filled; the other is outlined. */
export default function DemoEntry({ size = 'medium', stacked = false, quiet = false }: { size?: 'medium' | 'large'; stacked?: boolean; quiet?: boolean }) {
  const { enter } = useDemo()
  const [busy, setBusy] = useState(false)
  const go = (role: DemoRole) => {
    setBusy(true)
    void enter(role).finally(() => setBusy(false))
  }
  return (
    <div style={{ display: 'flex', flexDirection: stacked ? 'column' : 'row', flexWrap: 'wrap', gap: 12 }}>
      <Button variant={quiet ? 'outlined' : 'contained'} size={size} disabled={busy} startIcon={<DirectionsCarRoundedIcon />} onClick={() => go('USER')} sx={{ flex: quiet ? 1 : undefined }}>
        {quiet ? 'As a driver' : 'Try it as a driver'}
      </Button>
      <Button variant="outlined" size={size} disabled={busy} startIcon={<DashboardRoundedIcon />} onClick={() => go('ADMIN')} sx={{ flex: quiet ? 1 : undefined }}>
        {quiet ? 'As an operator' : 'Try it as an operator'}
      </Button>
    </div>
  )
}
