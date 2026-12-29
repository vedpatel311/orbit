import { useState } from 'react'

import { Button, Dialog } from '@/components/ui'
import { ApiError } from '@/services/api'
import { useUi } from '@/stores/ui'
import type { Database, Property } from '@/types'

import { PropertyFields } from './PropertyForm'
import { useDatabaseActions } from './useDatabases'

export function PropertyDialog({
  database,
  start,
  onClose,
}: {
  database: Database
  start: Property
  onClose: () => void
}) {
  const [property, setProperty] = useState(start)
  const { design } = useDatabaseActions(database.id)
  const toast = useUi((s) => s.toast)
  const { properties, views } = database
  const isNew = !properties.some((p) => p.id === start.id)
  const lossy = design.error instanceof ApiError && design.error.status === 409
  const save = (lose_values = false) =>
    design.mutate(
      {
        properties: isNew
          ? [...properties, property]
          : properties.map((p) => (p.id === property.id ? property : p)),
        lose_values,
      },
      { onSuccess: onClose },
    )
  const remove = () =>
    design.mutate(
      { properties: properties.filter((p) => p.id !== property.id) },
      {
        onSuccess: () => {
          onClose()
          toast(`Removed the column “${start.name}”`, {
            action: { label: 'Undo', run: () => design.mutate({ properties, views }) },
          })
        },
      },
    )
  return (
    <Dialog open title={isNew ? 'New column' : 'Change column'} onClose={onClose}>
      <form
        className="space-y-4 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <PropertyFields
          self={database.id}
          property={property}
          onChange={(next) => {
            design.reset()
            setProperty(next)
          }}
        />
        {design.error && (
          <p role="alert" className={lossy ? 'text-warn' : 'text-danger'}>
            {design.error.message}
          </p>
        )}
        <div className="flex gap-2">
          {!isNew && (
            <Button variant="danger" onClick={remove}>
              Remove column
            </Button>
          )}
          <span className="flex-1" />
          <Button onClick={onClose}>Cancel</Button>
          {lossy ? (
            <Button variant="danger" onClick={() => save(true)}>
              Change it anyway
            </Button>
          ) : (
            <Button type="submit" variant="primary" disabled={design.isPending}>
              Save
            </Button>
          )}
        </div>
      </form>
    </Dialog>
  )
}
