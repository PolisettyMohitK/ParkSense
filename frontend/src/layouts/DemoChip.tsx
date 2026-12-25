import { useState } from 'react'
import { useTheme } from '@mui/material'
import { useSnackbar } from 'notistack'
import DirectionsCarRoundedIcon from '@mui/icons-material/DirectionsCarRounded'
import DashboardRoundedIcon from '@mui/icons-material/DashboardRounded'
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded'
import LoginRoundedIcon from '@mui/icons-material/LoginRounded'
import { Popover, PopoverDivider, PopoverHeader, PopoverItem } from '../components/Popover'
import { useDemo } from '../hooks/useDemo'

/** Always says when the numbers are sample data, and is the place to switch sides or start over. */
export default function DemoChip({ role, onSignIn }: { role?: string; onSignIn: () => void }) {
  const theme = useTheme()
  const demo = useDemo()
  const { enqueueSnackbar } = useSnackbar()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  if (!demo.active) return null
  const driver = role === 'USER'
  const pick = (action: () => void) => () => {
    setAnchor(null)
    action()
  }
  return (
    <>
      <button type="button" className="demo-chip" aria-haspopup="menu" aria-expanded={Boolean(anchor)} onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <span className="demo-chip-dot" aria-hidden />
        Demo
      </button>
      <Popover open={Boolean(anchor)} anchor={anchor} onClose={() => setAnchor(null)} label="Demo" width={264}>
        <PopoverHeader>
          <div style={{ fontSize: 13, lineHeight: 1.5, color: theme.palette.text.secondary, maxWidth: 252 }}>
            Sample data, running in your browser. Nothing you do here is sent anywhere or charged.
          </div>
        </PopoverHeader>
        <PopoverDivider />
        <PopoverItem onClick={pick(() => void demo.enter(driver ? 'ADMIN' : 'USER'))}>
          {driver ? <DashboardRoundedIcon fontSize="small" /> : <DirectionsCarRoundedIcon fontSize="small" />}
          {driver ? 'Switch to the operator side' : 'Switch to the driver side'}
        </PopoverItem>
        <PopoverItem onClick={pick(() => void demo.reset().then(() => enqueueSnackbar('Demo data is back to the start.', { variant: 'success' })))}>
          <RestartAltRoundedIcon fontSize="small" />
          Start over
        </PopoverItem>
        <PopoverItem onClick={pick(onSignIn)}>
          <LoginRoundedIcon fontSize="small" />
          Leave the demo and sign in
        </PopoverItem>
      </Popover>
    </>
  )
}
