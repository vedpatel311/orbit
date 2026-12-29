import { describe, expect, it } from 'vitest'

import { arrange, newView } from '@/features/databases/logic'
import type { Database, DatabaseView, Property, PropertyValue } from '@/types'

const property = (id: string, type: Property['type'], options: string[] = []): Property => ({
  id,
  name: id,
  type,
  options: options.map((o) => ({ id: o, name: o.toUpperCase(), color: 'blue' })),
  target: null,
})
const record = (title: string, values: Record<string, PropertyValue> = {}) => ({
  id: title,
  database_id: 'd',
  title,
  values,
  created_at: '',
  updated_at: '',
})
const database: Database = {
  id: 'd',
  name: 'Books',
  title_name: 'Name',
  properties: [
    property('pages', 'number'),
    property('stage', 'status', ['open', 'done']),
    property('tags', 'multi_select', ['old', 'new']),
    property('read', 'checkbox'),
    property('about', 'relation'),
  ],
  views: [],
  linked: { p1: 'Desert planets' },
  records: [
    record('Item 10', { pages: 90, stage: 'done', tags: ['old'] }),
    record('Item 9', { stage: 'open', read: true, about: ['p1'] }),
    record('item 1', { pages: 412, tags: ['old', 'new'] }),
  ],
}
const show = (change: Partial<DatabaseView>, search = '') =>
  arrange(database, { ...newView('x', 'table'), ...change }, search).map((r) => r.title)

describe('arranging records', () => {
  it('sorts by the order that people expect, with empty ones last', () => {
    expect(show({ sorts: [{ by: 'title', descending: false }] })).toEqual([
      'item 1',
      'Item 9',
      'Item 10',
    ])
    expect(show({ sorts: [{ by: 'pages', descending: false }] })).toEqual([
      'Item 10',
      'item 1',
      'Item 9',
    ])
    expect(show({ sorts: [{ by: 'pages', descending: true }] })).toEqual([
      'item 1',
      'Item 10',
      'Item 9',
    ])
    expect(show({ sorts: [{ by: 'stage', descending: false }] })[0]).toBe('Item 9')
    expect(show({})).toEqual(['Item 10', 'Item 9', 'item 1'])
  })

  it('filters by type', () => {
    const by = (
      by: string,
      test: DatabaseView['filters'][number]['test'],
      value: string | number | null = null,
    ) => show({ filters: [{ by, test, value }] })
    expect(by('pages', 'more', 100)).toEqual(['item 1'])
    expect(by('pages', 'less', 100)).toEqual(['Item 10'])
    expect(by('tags', 'is', 'new')).toEqual(['item 1'])
    expect(by('tags', 'is_not', 'old')).toEqual(['Item 9'])
    expect(by('read', 'not_empty')).toEqual(['Item 9'])
    expect(by('about', 'contains', 'desert')).toEqual(['Item 9'])
    expect(by('gone', 'is', 'x')).toHaveLength(3)
    expect(by('title', 'contains')).toHaveLength(3)
  })

  it('searches in what is shown, not in ids', () => {
    expect(show({}, 'desert')).toEqual(['Item 9'])
    expect(show({}, 'p1')).toEqual([])
    expect(show({}, 'item DONE')).toEqual(['Item 10'])
  })
})
