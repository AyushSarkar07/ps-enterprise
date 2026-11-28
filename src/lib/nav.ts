import type { Permission } from './session'

export type NavIcon =
  | 'overview' | 'properties' | 'bookings' | 'clients' | 'availability' | 'map'
  | 'landlords' | 'approvals' | 'disputes' | 'activity' | 'quality' | 'settings'

export interface NavItem { href: string; label: string; perm: Permission; icon: NavIcon; group: 'Estate' | 'Sales' | 'Control' }

/** A live number shown beside a menu item. "alert" tones mean something is waiting on someone. */
export interface NavCount { n: number; tone: 'neutral' | 'ok' | 'warn' | 'danger'; hint: string }

// Order follows the brief. Items without the permission are not rendered, and the page itself
// checks again; the database is the final check.
export const NAV: NavItem[] = [
  { href: '/', label: 'Overview', perm: 'property.view', icon: 'overview', group: 'Estate' },
  { href: '/properties', label: 'Properties', perm: 'property.view', icon: 'properties', group: 'Estate' },
  { href: '/availability', label: 'Availability', perm: 'property.view', icon: 'availability', group: 'Estate' },
  { href: '/map', label: 'Estate map', perm: 'property.view', icon: 'map', group: 'Estate' },
  { href: '/bookings', label: 'Bookings', perm: 'booking.view', icon: 'bookings', group: 'Sales' },
  { href: '/clients', label: 'Clients', perm: 'client.view', icon: 'clients', group: 'Sales' },
  { href: '/landlords', label: 'Landlords', perm: 'landlord.view', icon: 'landlords', group: 'Sales' },
  { href: '/approvals', label: 'Approvals', perm: 'approvals.decide', icon: 'approvals', group: 'Control' },
  { href: '/disputes', label: 'Disputes', perm: 'dispute.view', icon: 'disputes', group: 'Control' },
  { href: '/data-quality', label: 'Data quality', perm: 'import.run', icon: 'quality', group: 'Control' },
  { href: '/activity', label: 'Activity log', perm: 'activity.view', icon: 'activity', group: 'Control' },
  { href: '/settings', label: 'Settings', perm: 'settings.manage', icon: 'settings', group: 'Control' },
]
