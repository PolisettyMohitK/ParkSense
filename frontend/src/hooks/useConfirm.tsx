import { useCallback, useRef, useState } from 'react'
import ConfirmDialog from '../components/ConfirmDialog'

interface ConfirmOptions {
  title: string
  message: string
  confirmLabel?: string
  /** Red button. On by default, because most confirmations guard something that cannot be undone. */
  destructive?: boolean
}

/**
 * Promise-based confirmation for destructive actions:
 *   const [confirm, confirmDialog] = useConfirm()
 *   if (await confirm({ title: 'Delete vehicle?', message: '…' })) remove(id)
 * Render `confirmDialog` once in the component.
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const [open, setOpen] = useState(false)
  const resolver = useRef<((value: boolean) => void) | null>(null)

  const confirm = useCallback((next: ConfirmOptions) => {
    setOptions(next)
    setOpen(true)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const settle = (value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setOpen(false)
  }

  const dialog = (
    <ConfirmDialog
      open={open}
      title={options?.title ?? ''}
      message={options?.message ?? ''}
      confirmLabel={options?.confirmLabel}
      destructive={options?.destructive}
      onConfirm={() => settle(true)}
      onClose={() => settle(false)}
    />
  )

  return [confirm, dialog] as const
}
