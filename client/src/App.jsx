import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import { GoogleDone } from './pages/GoogleAuth.jsx';
import Register from './pages/Register.jsx';
import AdminLogin from './pages/AdminLogin.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import { VerifyEmailNotice, VerifyEmailConfirm } from './pages/VerifyEmail.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import AppLayout from './layouts/AppLayout.jsx';
import UserDashboard from './pages/account/UserDashboard.jsx';
import EditProfile from './pages/account/EditProfile.jsx';
import Security from './pages/account/Security.jsx';
import ComingSoon from './pages/account/ComingSoon.jsx';
import CompleteProfile from './pages/account/completeProfile/CompleteProfile.jsx';
import Notifications from './pages/account/notifications/Notifications.jsx';
import NotificationView from './pages/account/notifications/NotificationView.jsx';
import SupportRequests from './pages/account/support/SupportRequests.jsx';
import SupportCreate from './pages/account/support/SupportCreate.jsx';
import SupportView from './pages/account/support/SupportView.jsx';
import ReferralAccount from './pages/account/referral/ReferralAccount.jsx';
import ReferralTeam from './pages/account/referral/ReferralTeam.jsx';
import ReferralTeamDetail from './pages/account/referral/ReferralTeamDetail.jsx';
import ReferralInvites from './pages/account/referral/ReferralInvites.jsx';
import ReferralPayouts from './pages/account/referral/ReferralPayouts.jsx';
import PayoutCreate from './pages/account/referral/PayoutCreate.jsx';
import PayoutView from './pages/account/referral/PayoutView.jsx';
import ReferralGateway from './pages/account/referral/ReferralGateway.jsx';
import Assessments from './pages/account/evaluation/Assessments.jsx';
import AssessmentTest from './pages/account/evaluation/AssessmentTest.jsx';
import Projects from './pages/account/projects/Projects.jsx';
import CategoryProjects from './pages/account/projects/CategoryProjects.jsx';
import ProjectDetails from './pages/account/projects/ProjectDetails.jsx';
import ProjectRegistration from './pages/account/projects/ProjectRegistration.jsx';
import ProjectSteps from './pages/account/projects/ProjectSteps.jsx';
import { ProjectApplied, ProjectWorkspace } from './pages/account/projects/ProjectByLegacyId.jsx';
import CollectionWork from './pages/account/work/collection/CollectionWork.jsx';
import CollectionFolder from './pages/account/work/collection/CollectionFolder.jsx';
import AdminDashboard from './pages/admin/AdminDashboard.jsx';
import UserOverview from './pages/admin/users/UserOverview.jsx';
import UserList from './pages/admin/users/UserList.jsx';
import UserForm from './pages/admin/users/UserForm.jsx';
import UserShow from './pages/admin/users/UserShow.jsx';
import UserActivityPage from './pages/admin/users/Activity.jsx';
import PermissionRequests from './pages/admin/users/PermissionRequests.jsx';
import AdminSupportList from './pages/admin/support/SupportList.jsx';
import AdminProjectList from './pages/admin/projects/ProjectList.jsx';
import AdminProjectForm from './pages/admin/projects/ProjectForm.jsx';
import AdminProjectShow from './pages/admin/projects/ProjectShow.jsx';
import AdminPrompts from './pages/admin/projects/Prompts.jsx';
import AdminQcTeamList from './pages/admin/qc/QcTeamList.jsx';
import AdminProjectReport from './pages/admin/reports/ProjectReport.jsx';
import AdminProjectReportDetail from './pages/admin/reports/ProjectReportDetail.jsx';
import AdminQcTeamForm from './pages/admin/qc/QcTeamForm.jsx';
import CollectionSubmissions from './pages/account/work/collection/CollectionSubmissions.jsx';
import SpeechWork, { OldReadAloudLink } from './pages/account/work/speech/SpeechWork.jsx';
import ReviewHome from './pages/review/collection/ReviewHome.jsx';
import ReviewContributor from './pages/review/collection/ReviewContributor.jsx';
import ReviewFolder from './pages/review/collection/ReviewFolder.jsx';
import QcHome from './pages/review/collection/QcHome.jsx';
import SpeechReview from './pages/review/speech/SpeechReview.jsx';
import { SPEECH_AREAS } from './pages/review/speech/speechReviewUtils.js';
import { AREAS } from './pages/review/collection/reviewUtils.js';
import AdminSupportShow from './pages/admin/support/SupportShow.jsx';
import AdminPayouts from './pages/admin/finance/Payouts.jsx';
import AdminPayoutShow from './pages/admin/finance/PayoutShow.jsx';
import ReferralSystem from './pages/admin/finance/ReferralSystem.jsx';
import AdminInvoices from './pages/admin/finance/Invoices.jsx';
import { ADMIN_PLACEHOLDERS } from './layouts/sidebarMenu.js';
import { captureReferral } from './lib/referral.js';

// Sidebar pages not ported yet (legacy URLs kept so links match the live site).
const PENDING = [];

export default function App() {
  const location = useLocation();
  useEffect(() => captureReferral(location.search), [location.search]);

  return (
    <Routes>
      {/* Public pages */}
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/auth/google" element={<GoogleDone />} />
      <Route path="/register" element={<Register />} />
      <Route path="/admin-login" element={<AdminLogin />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password/:token" element={<ResetPassword />} />
      <Route path="/verify-email/:token" element={<VerifyEmailConfirm />} />
      <Route
        path="/verify-email"
        element={
          <ProtectedRoute allowUnverified>
            <VerifyEmailNotice />
          </ProtectedRoute>
        }
      />

      {/* Logged-in area — legacy /account/* */}
      <Route
        path="/account"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<UserDashboard />} />
        <Route path="dashboard/edit" element={<EditProfile />} />
        <Route path="dashboard/security" element={<Security />} />
        <Route path="complete-profile" element={<CompleteProfile />} />
        <Route path="notification" element={<Notifications />} />
        <Route path="notification/:id" element={<NotificationView />} />
        <Route path="support" element={<SupportRequests />} />
        <Route path="support/create" element={<SupportCreate />} />
        <Route path="support/:ticketId/show" element={<SupportView />} />
        <Route path="referral" element={<ReferralAccount />} />
        <Route path="referral/all" element={<ReferralTeam />} />
        <Route path="referral/invoices/:project/:email" element={<ReferralTeamDetail />} />
        <Route path="referral/invite" element={<ReferralInvites />} />
        <Route path="referral/payouts" element={<ReferralPayouts />} />
        <Route path="referral/payouts/create" element={<PayoutCreate />} />
        <Route path="referral/payouts/:id/show" element={<PayoutView />} />
        <Route path="referral/gateway" element={<ReferralGateway />} />
        <Route path="evaluation-assessment" element={<Assessments key="test" type="test" />} />
        <Route path="certification-assessment" element={<Assessments key="certification" type="certification" />} />
        <Route path="evaluation-assessment-test/:randomId" element={<AssessmentTest />} />
        <Route path="projects" element={<Projects />} />
        <Route path=":category/projects" element={<CategoryProjects />} />
        <Route path="project-details/:uniqueId" element={<ProjectDetails />} />
        <Route path="project-applied/:id" element={<ProjectApplied />} />
        <Route path="project-registration/:uniqueId" element={<ProjectRegistration />} />
        <Route path="application-steps/:uniqueId" element={<ProjectSteps />} />
        <Route path="assign-project/:id" element={<ProjectWorkspace />} />
        <Route path="work/collection/:projectId" element={<CollectionWork />} />
        <Route path="work/collection/:projectId/folders/:folderId" element={<CollectionFolder />} />
        <Route path="work/collection/:projectId/submissions" element={<CollectionSubmissions />} />
        <Route path="work/speech/:projectId" element={<SpeechWork />} />
        {/* Read Aloud was renamed Speech (2026-12-10): old links land on the new page */}
        <Route path="work/read-aloud/:projectId/*" element={<OldReadAloudLink />} />
        {PENDING.map(([path, title, icon]) => (
          <Route key={path} path={path} element={<ComingSoon title={title} icon={icon} />} />
        ))}
      </Route>

      {/* Admin panel — legacy /admin/* (role:admin) */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute roles={['admin']}>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboard />} />
        <Route path="work/collection/:projectId" element={<ReviewHome key="admin" area={AREAS.admin} />} />
        <Route path="work/collection/:projectId/contributors/:userId" element={<ReviewContributor area={AREAS.admin} />} />
        <Route path="work/collection/:projectId/folders/:folderId" element={<ReviewFolder area={AREAS.admin} />} />
        <Route path="work/speech/:projectId" element={<SpeechReview key="admin" area={SPEECH_AREAS.admin} />} />
        {/* User Management — legacy /admin/accounts/* */}
        <Route path="accounts" element={<Navigate to="list" replace />} />
        <Route path="accounts/dashboard" element={<UserOverview />} />
        <Route path="accounts/list" element={<UserList />} />
        <Route path="accounts/create" element={<UserForm key="create" />} />
        <Route path="accounts/activity" element={<UserActivityPage />} />
        <Route path="accounts/activity/:email" element={<UserActivityPage />} />
        <Route path="accounts/:id/show" element={<UserShow />} />
        <Route path="accounts/:id/edit" element={<UserForm key="edit" />} />
        <Route path="user-projects-permission-request" element={<PermissionRequests />} />
        {/* Projects — legacy /admin/project-instruction + /admin/project-report-data, merged */}
        <Route path="projects" element={<AdminProjectList />} />
        <Route path="projects/new" element={<AdminProjectForm key="new" />} />
        <Route path="projects/report" element={<AdminProjectReport />} />
        <Route path="projects/:id/report" element={<AdminProjectReportDetail />} />
        <Route path="projects/:id/edit" element={<AdminProjectForm key="edit" />} />
        <Route path="projects/:id/prompts" element={<AdminPrompts />} />
        <Route path="projects/:id" element={<AdminProjectShow />} />
        {/* QC Management */}
        <Route path="qc-teams" element={<AdminQcTeamList />} />
        <Route path="qc-teams/new" element={<AdminQcTeamForm key="new" />} />
        <Route path="qc-teams/:id/edit" element={<AdminQcTeamForm key="edit" />} />
        <Route path="project-instruction" element={<Navigate to="/admin/projects" replace />} />
        <Route path="project-report-data" element={<Navigate to="/admin/projects/report" replace />} />
        {/* Support Requests — legacy /admin/support */}
        <Route path="support" element={<AdminSupportList />} />
        <Route path="support/:ticketId/show" element={<AdminSupportShow />} />
        {/* Finance — legacy /admin/referral/*, /admin/invoices */}
        <Route path="referral/payouts" element={<AdminPayouts />} />
        <Route path="referral/payouts/:id/show" element={<AdminPayoutShow />} />
        <Route path="referral/settings" element={<ReferralSystem />} />
        <Route path="invoices" element={<AdminInvoices />} />
        {ADMIN_PLACEHOLDERS.map(({ path, title, icon }) => (
          <Route key={path} path={path} element={<ComingSoon title={title} icon={icon} />} />
        ))}
      </Route>

      {/* Quality check — legacy /quality-assurance/* (role:quality_assurance|admin) */}
      <Route
        path="/quality-assurance"
        element={
          <ProtectedRoute roles={['quality_assurance', 'admin']}>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="collection" replace />} />
        <Route path="collection" element={<QcHome />} />
        <Route path="speech/:projectId" element={<SpeechReview key="qc" area={SPEECH_AREAS.qc} />} />
        <Route path="collection/:projectId" element={<ReviewHome key="qc" area={AREAS.qc} />} />
        <Route path="collection/:projectId/contributors/:userId" element={<ReviewContributor area={AREAS.qc} />} />
        <Route path="collection/:projectId/folders/:folderId" element={<ReviewFolder area={AREAS.qc} />} />
      </Route>

      <Route path="/dashboard" element={<Navigate to="/account/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
