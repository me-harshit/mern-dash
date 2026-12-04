/**
 * Sidebar menu as data (legacy nav-aside.blade.php, user/subscriber/admin "My Account" + "Projects" parts).
 * Add new pages here instead of editing Sidebar markup.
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
  add(member, { key: 'dashboard', id: 'dashboard-menu-item', to: '/account/dashboard', icon: 'fa-solid fa-chart-tree-map', label: 'My Dashboard' });
  add(member, { key: 'accounts', id: 'accounts', to: '/account/referral', icon: 'fa-solid fa-badge-dollar', label: 'Account' });

  const isUser = hasRole(user, 'user');
  add(isUser, { key: 'teams', id: 'teams', to: '/account/referral/all', icon: 'fas fa-users', label: 'Team' });
  add(isUser, {
    key: 'evaluation',
    icon: 'fa fa-clipboard',
    label: 'Evaluation',
    children: [
      { to: '/account/evaluation-assessment', label: 'Assessments' },
      { to: '/account/certification-assessment', label: 'Certifications' },
    ],
  });

  add(member, { key: 'support', id: 'support-requests', to: '/account/support', icon: 'fa-solid fa-messages-question', label: 'Support Requests' });
  add(member, {
    key: 'notifications',
    id: 'notifications',
    to: '/account/notification',
    icon: 'fa-solid fa-message-exclamation',
    label: 'Notifications',
    badge: nav?.unreadNotifications || 0,
  });

  add(hasRole(user, 'user', 'admin'), { key: 'cat-projects', category: 'Projects Section' });
  add(isUser, { key: 'projects', id: 'projects', to: '/account/projects', icon: 'fa-solid fa-boxes-packing', label: 'Projects' });
  add(Boolean(nav?.hasProjectPermissions), {
    key: 'my-projects',
    icon: 'fa fa-clipboard',
    label: 'My Projects',
    children: (nav?.myProjects || []).map((p) => ({ to: `/account/assign-project/${p.id}`, label: ucfirst(p.name) })),
  });

  return items;
}
