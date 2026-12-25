import type { ReactNode } from 'react'
import { IconButton, Tooltip } from '@mui/material'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'

/** Edit and delete at the end of a table row, named for people who cannot see the icons. */
export default function RowActions({ name, onEdit, onDelete, children }: { name: string; onEdit: () => void; onDelete: () => void; children?: ReactNode }) {
  return (
    <span style={{ whiteSpace: 'nowrap', color: 'var(--color-text-secondary)' }}>
      {children}
      <Tooltip title="Edit">
        <IconButton size="small" color="inherit" aria-label={`Edit ${name}`} onClick={onEdit}>
          <EditRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Delete">
        <IconButton size="small" color="inherit" aria-label={`Delete ${name}`} onClick={onDelete}>
          <DeleteOutlineRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </span>
  )
}
