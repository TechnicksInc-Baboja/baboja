const guestItems = (discoveryFlags) => [
  { label: 'All Demands', icon: 'home', href: '/browse' },
  ...(discoveryFlags?.explore_enabled !== false
    ? [{ label: 'Explore', icon: 'compass', href: '/explore' }]
    : []),
]

const discoveryItems = (discoveryFlags) => [
  ...(discoveryFlags?.explore_enabled !== false
    ? [{ label: 'Explore', icon: 'compass', href: '/explore' }]
    : []),
  ...(discoveryFlags?.reels_enabled !== false
    ? [{ label: 'Reels', icon: 'film', href: '/reels' }]
    : []),
  ...(discoveryFlags?.behavioural_personalisation_enabled !== false
    ? [{ label: 'For You', icon: 'sparkles', href: '/recommendations' }]
    : []),
]

export function getSideNav(role, isAuthenticated, discoveryFlags, isStaff = false) {
  if (!isAuthenticated) return guestItems(discoveryFlags)

  return [
    { label: 'Dashboard', icon: 'bar-chart', href: '/dashboard' },
    ...(isStaff ? [{ label: 'Call monitoring', icon: 'phone', href: '/admin/calls' }] : []),
    ...(role === 'seller' ? [{ label: 'All Demands', icon: 'home', href: '/browse' }] : []),
    ...discoveryItems(discoveryFlags),
    role === 'seller'
      ? { label: 'My Offers', icon: 'zap', href: '/offers' }
      : { label: 'My Posts', icon: 'bar-chart', href: '/my-posts' },
    { label: 'Orders', icon: 'package', href: '/orders' },
    { label: 'Disputes', icon: 'scale', href: '/disputes' },
    { label: 'Messages', icon: 'message-square', href: '/messages' },
    { label: 'Chat', icon: 'message-circle', href: '/chat' },
    { label: 'Settings', icon: 'settings', href: '/profile' },
  ]
}

export const SIDE_PROMO = {
  buyer: {
    title: 'Post a New Demand',
    description: 'Tell sellers what you need and get competitive offers.',
    cta: 'Post Demand',
    icon: 'plus',
    href: '/buyer-requests/create',
  },
  seller: {
    title: 'Browse Demands',
    description: 'Find buyer requests and submit your offers.',
    cta: 'Browse Demands',
    icon: 'search',
    href: '/browse',
  },
}
