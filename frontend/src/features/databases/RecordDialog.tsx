import { Trash2 } from 'lucide-react'

import { TextArea } from '@/components/fields'
import { Button, Dialog } from '@/components/ui'
import type { Database, DatabaseRecord } from '@/types'

import { useDatabaseActions } from './useDatabases'
import { ValueField } from './Value'

export function RecordDialog({
  database,
  record,
  onClose,
}: {
  database: Database
  record: DatabaseRecord
  onClose: () => void
}) {
  const { change, drop } = useDatabaseActions(database.id)
  return (
    <Dialog open wide="medium" title={database.title_name} onClose={onClose}>
      <TextArea
        singleLine
        label={database.title_name}
        placeholder="Untitled"
        value={record.title}
        onSave={(title) => change.mutate({ record: record.id, title })}
        className="mb-3 text-xl font-semibold"
      />
      <dl className="space-y-1 text-[13px]">
        {database.properties.map((p) => {
          const value = record.values[p.id]
          const save = (next: typeof value | null) =>
            change.mutate({ record: record.id, values: { [p.id]: next ?? null } })
          return (
            <div key={p.id} className="flex items-start gap-3">
              <dt className="w-36 shrink-0 truncate py-1.5 text-faint">{p.name}</dt>
              <dd className="min-w-0 flex-1">
                {p.type === 'text' ? (
                  <TextArea
                    label={p.name}
                    value={String(value ?? '')}
                    onSave={(text) => save(text.trim() || null)}
                    className="rounded-md px-2 py-1.5 hover:bg-hover focus:bg-hover"
                  />
                ) : (
                  <ValueField
                    property={p}
                    value={value}
                    linked={database.linked}
                    label={p.name}
                    onSave={save}
                  />
                )}
              </dd>
            </div>
          )
        })}
      </dl>
      <div className="mt-5 flex justify-between">
        <Button
          variant="danger"
          onClick={() => {
            onClose()
            drop.mutate(record.id)
          }}
        >
          <Trash2 size={14} /> Move to trash
        </Button>
        <Button onClick={onClose}>Done</Button>
      </div>
    </Dialog>
  )
}
