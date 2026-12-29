import type { ReactNode } from 'react'

import { cx } from '@/utils'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-2 text-[15px] font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: ReactNode
}) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-6 py-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium">
        {label}
        {hint && <span className="block font-normal text-faint">{hint}</span>}
      </label>
      {children}
    </div>
  )
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: Record<T, string>
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md bg-hover p-0.5">
      {(Object.entries(options) as [T, string][]).map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cx(
            'h-7 rounded-[5px] px-3 text-[13px] transition-colors',
            value === key ? 'bg-raised font-medium shadow-lift' : 'text-soft hover:text-ink',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
