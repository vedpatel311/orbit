import { useState } from 'react'

import { cx } from '@/utils'

import { inputClass } from './fields'
import { Button, Dialog } from './ui'

export function NameDialog({
  title,
  start,
  action = 'Save',
  onSave,
  onClose,
}: {
  title: string
  start: string
  action?: string
  onSave: (name: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(start)
  return (
    <Dialog open title={title} onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!name.trim()) return
          onSave(name.trim())
          onClose()
        }}
      >
        <input
          aria-label="Name"
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={cx(inputClass, 'min-w-0 flex-1')}
        />
        <Button type="submit" variant="primary">
          {action}
        </Button>
      </form>
    </Dialog>
  )
}
