import BarChart3 from 'lucide-react-native/icons/bar-chart-3'
import Compass from 'lucide-react-native/icons/compass'
import Film from 'lucide-react-native/icons/film'
import Home from 'lucide-react-native/icons/home'
import MessageCircle from 'lucide-react-native/icons/message-circle'
import MessageSquare from 'lucide-react-native/icons/message-square'
import Package from 'lucide-react-native/icons/package'
import Phone from 'lucide-react-native/icons/phone'
import Scale from 'lucide-react-native/icons/scale'
import Settings from 'lucide-react-native/icons/settings'
import Sparkles from 'lucide-react-native/icons/sparkles'
import Zap from 'lucide-react-native/icons/zap'

const ICONS = {
  'bar-chart': BarChart3,
  compass: Compass,
  film: Film,
  home: Home,
  'message-circle': MessageCircle,
  'message-square': MessageSquare,
  package: Package,
  phone: Phone,
  scale: Scale,
  settings: Settings,
  sparkles: Sparkles,
  zap: Zap,
}

export default function NavIcon({ name, size = 18, color, strokeWidth = 1.8 }) {
  const Icon = ICONS[name]
  if (!Icon) return null
  return <Icon size={size} color={color} strokeWidth={strokeWidth} />
}
