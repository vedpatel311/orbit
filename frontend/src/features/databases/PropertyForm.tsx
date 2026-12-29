import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'

import { inputClass, Select } from '@/components/fields'
import { Button, IconButton } from '@/components/ui'
import type { Property, PropertyType } from '@/types'
import { cx } from '@/utils'

import { COLORS, hasOptions, newId, newProperty, TYPES } from './logic'
import { useDatabases } from './useDatabases'

/** Everything about one column. Used for a new database and for changing a column. */
export function PropertyFields({
  property,
  onChange,
  self,
}: {
  property: Property
  onChange: (next: Property) => void
  /** The database it belongs to, once that exists. */
  self?: string
}) {
  const databases = useDatabases().data ?? []
  const { options, type } = property
  const set = (change: Partial<Property>) => onChange({ ...property, ...change })
  const move = (from: number, to: number) => {
    const next = [...options]
    next.splice(to, 0, ...next.splice(from, 1))
    set({ options: next })
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          required
          maxLength={100}
          aria-label="Column name"
          placeholder="Column name"
          value={property.name}
          onChange={(e) => set({ name: e.target.value })}
          className={cx(inputClass, 'min-w-0 flex-1')}
        />
        <Select
          boxed
          aria-label={`Type of ${property.name || 'the column'}`}
          value={type}
          onChange={(e) => {
            const next = newProperty(property.name, e.target.value as PropertyType)
            onChange({ ...next, id: property.id, options: options.length ? options : next.options })
          }}
        >
          {Object.entries(TYPES).map(([key, text]) => (
            <option key={key} value={key}>
              {text}
            </option>
          ))}
        </Select>
      </div>
      {type === 'relation' && (
        <Select
          boxed
          aria-label="Links to"
          className="w-full"
          value={property.target ?? 'pages'}
          onChange={(e) => set({ target: e.target.value })}
        >
          <option value="pages">Pages</option>
          {databases.map((d) => (
            <option key={d.id} value={d.id}>
              {d.id === self ? `${d.name} (this one)` : d.name}
            </option>
          ))}
        </Select>
      )}
      {hasOptions(type) && (
        <div className="space-y-1.5">
          {options.map((option, n) => {
            const setOption = (change: Partial<typeof option>) =>
              set({ options: options.map((o) => (o.id === option.id ? { ...o, ...change } : o)) })
            return (
              <div key={option.id} className="flex items-center gap-1">
                <button
                  type="button"
                  data-color={option.color}
                  aria-label={`Colour of ${option.name || 'this choice'}: ${option.color}`}
                  onClick={() =>
                    setOption({
                      color: COLORS[(COLORS.indexOf(option.color) + 1) % COLORS.length],
                    })
                  }
                  className="mx-1.5 size-4 shrink-0 rounded-full bg-tint"
                />
                <input
                  required
                  maxLength={100}
                  aria-label={`Choice ${n + 1}`}
                  value={option.name}
                  onChange={(e) => setOption({ name: e.target.value })}
                  className={cx(inputClass, 'h-7 min-w-0 flex-1')}
                />
                <IconButton
                  icon={ArrowUp}
                  label="Move up"
                  disabled={n === 0}
                  className="disabled:opacity-30"
                  onClick={() => move(n, n - 1)}
                />
                <IconButton
                  icon={ArrowDown}
                  label="Move down"
                  disabled={n === options.length - 1}
                  className="disabled:opacity-30"
                  onClick={() => move(n, n + 1)}
                />
                <IconButton
                  icon={X}
                  label={`Remove ${option.name || 'this choice'}`}
                  onClick={() => set({ options: options.filter((o) => o.id !== option.id) })}
                />
              </div>
            )
          })}
          <Button
            onClick={() =>
              set({
                options: [
                  ...options,
                  { id: newId(), name: '', color: COLORS[options.length % COLORS.length]! },
                ],
              })
            }
          >
            <Plus size={13} /> Add a choice
          </Button>
        </div>
      )}
    </div>
  )
}
