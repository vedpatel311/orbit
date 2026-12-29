import {
  Archive,
  Atom,
  Bookmark,
  BookOpen,
  Brain,
  Briefcase,
  Calendar,
  Camera,
  ChartLine,
  CircleCheck,
  Code,
  Coffee,
  Compass,
  FileText,
  Flag,
  FlaskConical,
  Folder,
  Globe,
  GraduationCap,
  Heart,
  House,
  Lightbulb,
  List,
  Map,
  MessageCircle,
  Mic,
  Mountain,
  Music,
  Newspaper,
  Palette,
  PenLine,
  Plane,
  Rocket,
  Search,
  ShoppingCart,
  Sprout,
  Star,
  Target,
  Telescope,
  Users,
  Utensils,
  Wallet,
  Wrench,
  type LucideIcon,
} from 'lucide-react'

import { cx } from '@/utils'

export const PAGE_ICONS: Record<string, LucideIcon> = {
  file: FileText,
  book: BookOpen,
  pen: PenLine,
  bookmark: Bookmark,
  list: List,
  folder: Folder,
  archive: Archive,
  newspaper: Newspaper,
  briefcase: Briefcase,
  graduation: GraduationCap,
  target: Target,
  flag: Flag,
  rocket: Rocket,
  check: CircleCheck,
  chart: ChartLine,
  calendar: Calendar,
  wallet: Wallet,
  cart: ShoppingCart,
  code: Code,
  wrench: Wrench,
  flask: FlaskConical,
  atom: Atom,
  brain: Brain,
  lightbulb: Lightbulb,
  telescope: Telescope,
  search: Search,
  compass: Compass,
  map: Map,
  globe: Globe,
  plane: Plane,
  mountain: Mountain,
  house: House,
  users: Users,
  message: MessageCircle,
  heart: Heart,
  star: Star,
  sprout: Sprout,
  coffee: Coffee,
  utensils: Utensils,
  music: Music,
  mic: Mic,
  camera: Camera,
  palette: Palette,
}

export function PageIcon({
  name,
  size = 15,
  className,
}: {
  name: string | null
  size?: number
  className?: string
}) {
  const Icon = PAGE_ICONS[name ?? 'file'] ?? FileText
  return (
    <Icon
      size={size}
      strokeWidth={1.7}
      aria-hidden="true"
      className={cx('shrink-0', name ? 'text-soft' : 'text-faint', className)}
    />
  )
}
