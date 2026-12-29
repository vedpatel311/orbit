import {
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  type LucideIcon,
} from 'lucide-react'

export const isPicture = (mime: string) => /^image\/(png|jpeg|gif|webp|avif)$/.test(mime)

const ICONS: [RegExp, LucideIcon][] = [
  [/^image/, FileImage],
  [/^audio/, FileAudio],
  [/^video/, FileVideo],
  [/sheet|csv/, FileSpreadsheet],
  [/presentation/, Presentation],
  [/json/, FileJson],
  [/zip/, FileArchive],
  [/^text|pdf|word/, FileText],
  [/./, File],
]

export function FileIcon({ mime, size = 15 }: { mime: string; size?: number }) {
  const [, Icon] = ICONS.find(([pattern]) => pattern.test(mime))!
  return <Icon size={size} strokeWidth={1.7} className="shrink-0 text-faint" />
}
