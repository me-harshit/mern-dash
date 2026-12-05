/**
 * Sidebar menu as data (legacy nav-aside.blade.php, user/subscriber/admin "My Account" + "Projects" parts).
 * Add new pages here instead of editing Sidebar markup.
 * Icons: Font Awesome Pro `fa-regular` (outline); the sidebar swaps to `fa-solid` (filled) on the active page.
 */
export const hasRole = (user, ...roles) => (user?.roles || []).some((r) => roles.includes(r));

const ucfirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

export function buildMenu(user, nav) {
  const items = [];
  const add = (cond, item) => cond && items.push(item);

  add(hasRole(user, 'admin'), { key: 'cat-account', category: 'My Account' });
  add(hasRole(user, 'user', 'subscriber') && !hasRole(user, 'admin'), {
    key: 'cat-account',
    category: 'My Account',
    className: 'mt-4',
  });

  const member = hasRole(user, 'admin', 'user', 'subscriber');
  add(member, { key: 'dashboard', id: 'dashboard-menu-item', to: '/account/dashboard', icon: 'fa-regular fa-grid-2', label: 'My Dashboard' });
  add(member, { key: 'accounts', id: 'accounts', to: '/account/referral', icon: 'fa-regular fa-wallet', label: 'Account' });

  const isUser = hasRole(user, 'user');
  add(isUser, { key: 'teams', id: 'teams', to: '/account/referral/all', icon: 'fa-regular fa-user-group', label: 'Team' });
  add(isUser, {
    key: 'evaluation',
    icon: 'fa-regular fa-clipboard-check',
    label: 'Evaluation',
    children: [
      { to: '/account/evaluation-assessment', label: 'Assessments' },
      { to: '/account/certification-assessment', label: 'Certifications' },
    ],
  });

  add(member, { key: 'support', id: 'support-requests', to: '/account/support', icon: 'fa-regular fa-headset', label: 'Support Requests' });
  add(member, {
    key: 'notifications',
    id: 'notifications',
    to: '/account/notification',
    icon: 'fa-regular fa-bell',
    label: 'Notifications',
    badge: nav?.unreadNotifications || 0,
  });

  add(hasRole(user, 'user', 'admin'), { key: 'cat-projects', category: 'Projects Section' });
  add(isUser, {
    key: 'projects',
    id: 'projects',
    to: '/account/projects',
    icon: 'fa-regular fa-layer-group',
    label: 'Projects',
    // also highlighted on the category / details / registration / steps pages
    match: /^\/account\/(projects|[a-z_]+\/projects|project-details|project-applied|project-registration|application-steps)(\/|$)/,
  });
  add(Boolean(nav?.hasProjectPermissions), {
    key: 'my-projects',
    icon: 'fa-regular fa-folder-open',
    label: 'My Projects',
    children: (nav?.myProjects || []).map((p) => ({ to: `/account/assign-project/${p.id}`, label: ucfirst(p.name) })),
  });

  return items;
}
