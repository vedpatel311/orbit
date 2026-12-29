import { X } from 'lucide-react'

import { useUi } from '@/stores/ui'

import { IconButton } from './ui'

export function Toasts() {
  const { toasts, dismissToast } = useUi()
  return (
    <div aria-live="polite" className="fixed right-5 bottom-5 z-50 flex w-80 flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : undefined}
          className="animate-pop flex items-center gap-2 rounded-lg border border-line bg-raised py-2 pr-2 pl-3.5 text-[13px] shadow-pop"
        >
          <span className={toast.tone === 'error' ? 'flex-1 text-danger' : 'flex-1'}>
            {toast.text}
          </span>
          {toast.action && (
            <button
              type="button"
              className="rounded px-1.5 py-0.5 font-medium text-accent hover:bg-hover"
              onClick={() => {
                toast.action?.run()
                dismissToast(toast.id)
              }}
            >
              {toast.action.label}
            </button>
          )}
          <IconButton icon={X} label="Dismiss" tip={false} onClick={() => dismissToast(toast.id)} />
        </div>
      ))}
    </div>
  )
}
