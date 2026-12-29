import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '@/components/ui'
import { cx } from '@/utils'
import { addDays, fromIso, startOfWeek, toIso, today } from '@/utils/dates'

/** A small month to jump around with. The days on screen are marked. */
export function MiniMonth({
  days,
  monday,
  onPick,
}: {
  days: string[]
  monday: boolean
  onPick: (day: string) => void
}) {
  const shown = days[Math.floor(days.length / 2)]!
  // Browsing here moves only this month, until the main view goes somewhere else.
  const [browsed, setBrowsed] = useState({ from: shown, month: '' })
  const month = (browsed.from === shown && browsed.month) || shown.slice(0, 7)
  const browse = (by: number) => {
    const d = fromIso(`${month}-01`)
    setBrowsed({
      from: shown,
      month: toIso(new Date(d.getFullYear(), d.getMonth() + by, 1)).slice(0, 7),
    })
  }
  const first = startOfWeek(`${month}-01`, monday)
  return (
    <div className="mb-5">
      <div className="mb-1 flex items-center">
        <p className="flex-1 pl-1.5 text-[13px] font-semibold">
          {fromIso(`${month}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </p>
        <IconButton
          icon={ChevronLeft}
          label="Earlier month"
          tip={false}
          onClick={() => browse(-1)}
        />
        <IconButton icon={ChevronRight} label="Later month" tip={false} onClick={() => browse(1)} />
      </div>
      <div className="grid grid-cols-7 gap-y-px text-center text-[11px]">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="pb-1 text-faint">
            {fromIso(addDays(first, i)).toLocaleDateString(undefined, { weekday: 'narrow' })}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((day) => (
          <button
            key={day}
            type="button"
            aria-label={`Go to ${fromIso(day).toLocaleDateString(undefined, { dateStyle: 'long' })}`}
            onClick={() => onPick(day)}
            className={cx(
              'h-6 tabular-nums hover:bg-active',
              days.includes(day) && 'bg-active',
              days[0] === day && 'rounded-l-md',
              days.at(-1) === day && 'rounded-r-md',
              !days.includes(day) && 'rounded-md',
              day === today() && 'font-bold text-accent',
              !day.startsWith(month) && 'text-faint/60',
            )}
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
    </div>
  )
}
