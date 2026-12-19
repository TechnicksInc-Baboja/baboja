// Bottom navigation configuration.
//
// Both roles share Wallet, Notifications and Chat on top of Home (Dashboard).
// Buyers replace the Profile slot with the website's centre "+" action
// (`.bn-plus`), which opens the new-demand form; Profile stays reachable for
// buyers from the drawer (Settings → `/profile`) and from the header menu.
// The action is not a route, so it never renders an active state.
//
// The role-specific destinations that used to be tabs (My Posts / My Offers,
// Orders, the legacy Messages list) live in the drawer (see `sideMenu.js`) so
// the bar stays focused on the screens people check every day.
//
// `name` matches the Expo Router file name inside `(tabs)/`; `href` is the URL
// the bar navigates to. Keeping both means the bar can navigate by href even if
// a screen is not part of the current tab state.

const dashboard = {
  name: 'dashboard',
  label: 'Dashboard',
  icon: 'home',
  href: '/dashboard',
}

const wallet = {
  name: 'wallet',
  label: 'Wallet',
  icon: 'credit-card',
  href: '/wallet',
}

const notifications = {
  name: 'notifications',
  label: 'Notifications',
  icon: 'bell',
  href: '/notifications',
}

const chat = {
  name: 'chat',
  label: 'Chat',
  icon: 'message-circle',
  href: '/chat',
}

const profile = {
  name: 'profile',
  label: 'Profile',
  icon: 'user',
  href: '/profile',
}

// Buyer-only action button. Mirrors the website's `.bn-plus` button, which
// navigates to the create-demand screen instead of switching tabs. It takes the
// centre slot of the buyer bar (position 3 of 5), so it sits dead centre.
export const POST_DEMAND_ACTION = {
  name: 'create-request',
  label: 'Post New Demand',
  icon: 'plus',
  action: true,
  href: '/buyer-requests/create',
}

export const TABS = {
  buyer: [dashboard, wallet, POST_DEMAND_ACTION, notifications, chat],
  seller: [dashboard, wallet, notifications, chat, profile],
}
