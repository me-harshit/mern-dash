/**
 * Sidebar menu as data (legacy nav-aside.blade.php, user/subscriber/admin "My Account" + "Projects" parts).
 * Add new pages here instead of editing Sidebar markup.
 * Icons: Font Awesome Pro `fa-regular` (outline); the sidebar swaps to `fa-solid` (filled) on the active page.
 */
/** Work types whose module is built: their projects open /account/work/<workType>/<uniqueId>. */
const WORK_AREAS = ['collection', 'read-aloud'];

export const hasRole = (user, ...roles) => (user?.roles || []).some((r) => roles.includes(r));

const ucfirst = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

/**
 * Admin panel menu (legacy nav-aside @role('admin') part; legacy URLs kept). `built: false` pages render the
 * ComingSoon placeholder (App.jsx reads ADMIN_PLACEHOLDERS). Left out for now: Upwork, External Project,
 * Mailing System, and legacy-installer pages (Activation, Upgrade Software, Database Backup, TTS studio settings).
 */
export const ADMIN_MENU = [
  { key: 'admin-dashboard', to: '/admin/dashboard', icon: 'fa-regular fa-chart-tree-map', label: 'Admin Dashboard', built: true },
  {
    key: 'admin-users',
    icon: 'fa-regular fa-users-gear',
    label: 'User Management',
    children: [
      { to: '/admin/accounts/dashboard', label: 'User Dashboard', built: true },
      // user pages (/create, /:id/show, /:id/edit) keep "User List" highlighted
      { to: '/admin/accounts/list', label: 'User List', built: true, match: /^\/admin\/accounts\/(list|create|[a-f\d]{24}\/(show|edit))/ },
      { to: '/admin/accounts/activity', label: 'Activity Monitoring', built: true },
      { to: '/admin/user-projects-permission-request', label: 'Project Permissions', built: true },
    ],
  },
  {
    // one area for the legacy "Project", "Add Projects" and "Projects Report Data" menus;
    // Create Project is the button on All Projects (the form keeps All Projects highlighted)
    key: 'admin-projects',
    icon: 'fa-regular fa-diagram-project',
    label: 'Projects',
    children: [
      { to: '/admin/projects', label: 'All Projects', built: true, match: /^\/admin\/(projects\/?$|projects\/new|projects\/[a-f\d]{24}(\/(?!report)|$)|project-instruction|work\/)/ },
      // legacy "Projects Report Data"; a project's own report keeps it highlighted
      { to: '/admin/projects/report', label: 'Project Report', built: true, match: /^\/admin\/(projects\/report|projects\/[a-f\d]{24}\/report|project-report-data)/ },
    ],
  },
  {
    key: 'admin-qc',
    icon: 'fa-regular fa-user-shield',
    label: 'QC Management',
    children: [{ to: '/admin/qc-teams', label: 'QC Teams', built: true, match: /^\/admin\/qc-teams(\/|$)/ }],
  },
  {
    key: 'admin-assessment',
    icon: 'fa-regular fa-clipboard-check',
    label: 'Assessment',
    children: [
      { to: '/admin/assessment', label: 'Assessment Dashboard' },
      { to: '/admin/assessment/create', label: 'Create Assessment' },
      { to: '/admin/assessment/result', label: 'Assessment Results' },
      { to: '/admin/assessment/candidate', label: 'Assessment Candidates' },
    ],
  },
  {
    key: 'admin-finance',
    icon: 'fa-regular fa-sack-dollar',
    label: 'Finance',
    children: [
      { to: '/admin/referral/payouts', label: 'Referral Payouts', built: true, match: /^\/admin\/referral\/payouts\// },
      { to: '/admin/referral/settings', label: 'Referral System', built: true },
      { to: '/admin/invoices', label: 'Invoices', built: true },
    ],
  },
  { key: 'admin-support', to: '/admin/support', icon: 'fa-regular fa-headset', label: 'Support Requests', built: true },
  {
    key: 'admin-notifications',
    icon: 'fa-regular fa-bullhorn',
    label: 'Notifications',
    children: [
      { to: '/admin/notifications', label: 'Mass Notifications' },
      { to: '/admin/notifications/system', label: 'System Notifications' },
    ],
  },
  {
    key: 'admin-frontend',
    icon: 'fa-regular fa-browser',
    label: 'Frontend',
    children: [
      { to: '/admin/settings/blog', label: 'Blogs' },
      { to: '/admin/settings/faq', label: 'FAQs' },
      { to: '/admin/settings/terms', label: 'Pages' },
    ],
  },
  {
    key: 'admin-settings',
    icon: 'fa-regular fa-sliders',
    label: 'Settings',
    children: [
      { to: '/admin/settings/global', label: 'Global Settings' },
      { to: '/admin/settings/registration', label: 'Registration Settings' },
      { to: '/admin/settings/smtp', label: 'SMTP Settings' },
    ],
  },
];

/** Admin pages not built yet → { path (relative to /admin), title, icon } for ComingSoon routes. */
export const ADMIN_PLACEHOLDERS = ADMIN_MENU.flatMap((m) =>
  m.children ? m.children.filter((c) => !c.built).map((c) => ({ path: c.to.slice('/admin/'.length), title: c.label, icon: m.icon })) : m.built ? [] : [{ path: m.to.slice('/admin/'.length), title: m.label, icon: m.icon }],
);

export function buildMenu(user, nav) {
  const items = [];
  const add = (cond, item) => cond && items.push(item);

  if (hasRole(user, 'admin')) {
    items.push({ key: 'cat-admin', category: 'Admin Panel' });
    // eslint-disable-next-line no-unused-vars
    ADMIN_MENU.forEach(({ built, ...item }) => items.push(item));
  }
  add(hasRole(user, 'admin'), { key: 'cat-account', category: 'My Account', className: 'mt-4' });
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

  add(hasRole(user, 'user') || Boolean(nav?.hasProjectPermissions), { key: 'cat-projects', category: 'Projects Section' });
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
    // ported work types open their module's work area; the rest still go through the legacy /assign-project link
    children: (nav?.myProjects || []).map((p) =>
      WORK_AREAS.includes(p.workType) && p.uniqueId
        ? { to: `/account/work/${p.workType}/${p.uniqueId}`, label: ucfirst(p.name), match: new RegExp(`^/account/work/${p.workType}/${p.uniqueId.replace(/[^A-Za-z0-9]/g, '')}(/|$)`) }
        : { to: `/account/assign-project/${p.id}`, label: ucfirst(p.name) }
    ),
  });

  // quality check (legacy QA sidebar): folders an admin assigned to this QC user
  add(hasRole(user, 'quality_assurance'), { key: 'cat-qc', category: 'Quality Check', className: 'mt-4' });
  add(hasRole(user, 'quality_assurance'), {
    key: 'qc-queue',
    id: 'qc-queue',
    to: '/quality-assurance/collection',
    icon: 'fa-regular fa-list-check',
    label: 'Review queue',
    match: /^\/quality-assurance\//,
  });

  return items;
}
