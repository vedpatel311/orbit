import { Dialog as RDialog, DropdownMenu, Tooltip as RTooltip } from 'radix-ui'
import { X, type LucideIcon } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'

import { cx } from '@/utils'

type ButtonProps = ComponentProps<'button'> & { variant?: 'primary' | 'quiet' | 'danger' }

export function Button({ variant = 'quiet', className, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex h-7.5 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap transition-[background-color,opacity,transform] active:scale-[0.98] disabled:opacity-50',
        variant === 'primary' && 'bg-primary text-on-primary hover:opacity-85',
        variant === 'quiet' && 'bg-raised shadow-lift hover:bg-hover',
        variant === 'danger' && 'text-danger shadow-lift hover:bg-hover',
        className,
      )}
      {...props}
    />
  )
}

type IconButtonProps = Omit<ComponentProps<'button'>, 'children'> & {
  icon: LucideIcon
  label: string
  shortcut?: string
  active?: boolean
  tip?: boolean
}

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  active,
  tip = true,
  className,
  ...props
}: IconButtonProps) {
  const button = (
    <button
      type="button"
      aria-label={label}
      className={cx(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover',
        active ? 'text-accent' : 'text-faint',
        className,
      )}
      {...props}
    >
      <Icon size={16} strokeWidth={1.8} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
  if (!tip) return button
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{button}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          sideOffset={6}
          className="z-50 flex items-center gap-2 rounded-md bg-midnight px-2 py-1 text-xs text-[#f8fafc] shadow-pop"
        >
          {label}
          {shortcut && <span className="opacity-60">{shortcut}</span>}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  )
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children?: ReactNode
  wide?: boolean | 'medium'
}) {
  return (
    <RDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 bg-black/35 dark:bg-black/60" />
        <RDialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={cx(
            'animate-pop fixed top-[12vh] left-1/2 z-50 flex max-h-[76vh] w-[calc(100vw-32px)] -translate-x-1/2 flex-col rounded-xl bg-raised shadow-pop outline-none',
            wide === 'medium' ? 'max-w-2xl' : wide ? 'max-w-4xl' : 'max-w-md',
          )}
        >
          <header className="flex items-start gap-4 px-5 pt-4 pb-3">
            <div className="flex-1">
              <RDialog.Title className="text-[15px] font-semibold">{title}</RDialog.Title>
              {description && (
                <RDialog.Description className="mt-1 text-[13px] text-soft">
                  {description}
                </RDialog.Description>
              )}
            </div>
            <RDialog.Close asChild>
              <IconButton icon={X} label="Close" tip={false} className="-mr-1.5" />
            </RDialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-auto px-5 pb-5">{children}</div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  )
}

export type MenuItem =
  | 'separator'
  | { label: string; icon: LucideIcon; onSelect: () => void; danger?: boolean; keys?: string }

export function Menu({
  trigger,
  items,
  align = 'start',
}: {
  trigger: ReactNode
  items: MenuItem[]
  align?: 'start' | 'end'
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={4}
          className="animate-pop z-50 min-w-48 rounded-lg bg-raised p-1 shadow-pop"
        >
          {items.map((item, i) =>
            item === 'separator' ? (
              <DropdownMenu.Separator key={i} className="my-1 h-px bg-line" />
            ) : (
              <DropdownMenu.Item
                key={item.label}
                onSelect={item.onSelect}
                className={cx(
                  'flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] outline-none data-highlighted:bg-hover',
                  item.danger && 'text-danger',
                )}
              >
                <item.icon size={15} strokeWidth={1.8} className="opacity-70" />
                <span className="flex-1">{item.label}</span>
                {item.keys && <kbd className="font-sans text-xs text-faint">{item.keys}</kbd>}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function Empty({
  title,
  icon: Icon,
  children,
}: {
  title: string
  /** Given on a screen of its own, where the message stands in the middle. */
  icon?: LucideIcon
  children?: ReactNode
}) {
  if (Icon) {
    return (
      <div className="mx-auto flex max-w-sm flex-col items-center px-6 pt-[14vh] text-center text-[13px]">
        <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-hover text-faint">
          <Icon size={20} strokeWidth={1.7} />
        </span>
        <p className="text-[15px] font-semibold">{title}</p>
        {children && <div className="mt-1 text-soft">{children}</div>}
      </div>
    )
  }
  return (
    <div className="py-3 text-[13px]">
      <p className="text-soft">{title}</p>
      {children && <div className="mt-0.5 text-faint">{children}</div>}
    </div>
  )
}

export function Problem({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-md px-6 py-24 text-center">
      <p className="text-lg font-semibold">This didn’t load</p>
      <p className="mt-2 text-soft">{error.message}</p>
      {retry && (
        <Button className="mt-5" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  )
}

/** Text from the search API, with matches between \x02 and \x03. */
export function Marked({ text }: { text: string }) {
  return text.split('\x02').map((part, i) => {
    if (i === 0) return part
    const [hit, rest] = part.split('\x03')
    return (
      <span key={i}>
        <mark className="rounded-sm bg-accent-soft text-accent">{hit}</mark>
        {rest}
      </span>
    )
  })
}
