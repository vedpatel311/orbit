import type {
  Database,
  DatabaseRecord,
  DatabaseView,
  FilterTest,
  Property,
  PropertyType,
  PropertyValue,
  ProjectColor,
  ViewFilter,
} from '@/types'

export const TYPES: Record<PropertyType, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  checkbox: 'Checkbox',
  select: 'Choice',
  multi_select: 'Several choices',
  status: 'Status',
  url: 'Web address',
  email: 'Email',
  relation: 'Link to pages or records',
}
export const COLORS: ProjectColor[] = ['blue', 'teal', 'green', 'amber', 'rose', 'violet']
export const hasOptions = (type: PropertyType) =>
  type === 'select' || type === 'multi_select' || type === 'status'

export const newId = () => crypto.randomUUID().replaceAll('-', '')

export const newProperty = (name: string, type: PropertyType = 'text'): Property => ({
  id: newId(),
  name,
  type,
  options:
    type === 'status'
      ? ['To do', 'In progress', 'Done'].map((o, i) => ({
          id: newId(),
          name: o,
          color: COLORS[i]!,
        }))
      : [],
  target: type === 'relation' ? 'pages' : null,
})

export const newView = (name: string, kind: DatabaseView['kind']): DatabaseView => ({
  id: newId(),
  name,
  kind,
  group_by: null,
  date_by: null,
  sorts: [],
  filters: [],
  hidden: [],
})

type Linked = Database['linked']
const TITLE: Property = { id: 'title', name: '', type: 'text', options: [], target: null }

/** What a value reads like, for searching, filtering and cards. */
export function asText(property: Property, value: PropertyValue | undefined, linked: Linked) {
  if (value === undefined || value === false) return ''
  if (value === true) return 'Yes'
  const names = Object.fromEntries(property.options.map((o) => [o.id, o.name]))
  if (Array.isArray(value))
    return value
      .map((v) => (property.type === 'relation' ? linked[v] : names[v]))
      .filter(Boolean)
      .join(', ')
  return hasOptions(property.type) ? (names[String(value)] ?? '') : String(value)
}

export function testsFor(type: PropertyType): Partial<Record<FilterTest, string>> {
  const always = { empty: 'is empty', not_empty: 'is not empty' }
  if (type === 'checkbox') return { not_empty: 'is ticked', empty: 'is not ticked' }
  if (type === 'number') return { is: '=', more: 'more than', less: 'less than', ...always }
  if (type === 'date') return { is: 'is on', more: 'is after', less: 'is before', ...always }
  if (type === 'select' || type === 'status') return { is: 'is', is_not: 'is not', ...always }
  if (type === 'multi_select') return { is: 'includes', is_not: 'does not include', ...always }
  return { contains: 'contains', ...always }
}

function passes(filter: ViewFilter, property: Property, record: DatabaseRecord, linked: Linked) {
  const value = property.id === 'title' ? record.title : record.values[property.id]
  const isEmpty =
    value === undefined ||
    value === '' ||
    value === false ||
    (Array.isArray(value) && !value.length)
  if (filter.test === 'empty') return isEmpty
  if (filter.test === 'not_empty') return !isEmpty
  // A filter that isn't filled in yet hides nothing.
  if (filter.value === null || filter.value === '') return true
  const wanted = filter.value
  if (filter.test === 'contains')
    return asText(property, value, linked).toLowerCase().includes(String(wanted).toLowerCase())
  const same = Array.isArray(value) ? value.includes(String(wanted)) : value === wanted
  if (filter.test === 'is') return same
  if (filter.test === 'is_not') return !same
  if (isEmpty) return false
  return filter.test === 'more' ? value! > wanted : value! < wanted
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function compare(property: Property, a: DatabaseRecord, b: DatabaseRecord, linked: Linked) {
  const read = (r: DatabaseRecord) =>
    property.id === 'title' ? r.title || undefined : r.values[property.id]
  const [x, y] = [read(a), read(b)]
  if (property.type === 'checkbox') return Number(!!x) - Number(!!y)
  if (typeof x === 'number' && typeof y === 'number') return x - y
  if (property.type === 'select' || property.type === 'status') {
    // Choices have an order of their own.
    const place = (v: unknown) => property.options.findIndex((o) => o.id === v)
    return place(x) - place(y)
  }
  return collator.compare(asText(property, x, linked), asText(property, y, linked))
}

/** The records a view shows, in its order. */
export function arrange(database: Database, view: DatabaseView, search = '') {
  const { linked, properties } = database
  const byId = new Map([TITLE, ...properties].map((p) => [p.id, p]))
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = database.records.filter((record) => {
    if (
      !view.filters.every((f) => {
        const property = byId.get(f.by)
        return !property || passes(f, property, record, linked)
      })
    )
      return false
    if (!words.length) return true
    const text = [record.title, ...properties.map((p) => asText(p, record.values[p.id], linked))]
      .join('\n')
      .toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const missing = (r: DatabaseRecord, p: Property) =>
    p.id === 'title' ? !r.title : p.type !== 'checkbox' && r.values[p.id] === undefined
  return view.sorts.length
    ? rows.sort((a, b) => {
        for (const { by, descending } of view.sorts) {
          const property = byId.get(by)
          if (!property) continue
          // Empty ones come last either way.
          const gap = Number(missing(a, property)) - Number(missing(b, property))
          if (gap) return gap
          const order = compare(property, a, b, linked)
          if (order) return descending ? -order : order
        }
        return 0
      })
    : rows
}
