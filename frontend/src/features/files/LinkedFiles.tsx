import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { api } from '@/services/api'

import { FileIcon } from './FileIcon'

/** Files put with a page or project. Nothing when there are none. */
export function LinkedFiles({ kind, id }: { kind: 'page' | 'project'; id: string }) {
  const { data = [] } = useQuery({
    queryKey: ['files', kind, id],
    queryFn: () => api.files({ kind, id }),
  })
  if (!data.length) return null
  return (
    <section className="mb-4 border-t border-line pt-4">
      <h2 className="text-xs font-medium text-faint">Files</h2>
      <ul className="mt-1.5 -ml-2">
        {data.map((f) => (
          <li key={f.id}>
            <Link
              to={`/files?file=${f.id}`}
              className="flex h-8 items-center gap-2 rounded-md px-2 text-[13px] hover:bg-hover"
            >
              <FileIcon mime={f.mime} /> <span className="truncate">{f.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
