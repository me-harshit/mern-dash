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
import { captureReferral } from './lib/referral.js';

// Sidebar pages not ported yet (legacy URLs kept so links match the live site).
const PENDING = [
  ['referral', 'Account', 'fa-solid fa-badge-dollar'],
  ['referral/all', 'Team', 'fas fa-users'],
  ['referral/invite', 'Invite Friends', 'fa-solid fa-user-plus'],
  ['evaluation-assessment', 'Assessments', 'fa fa-clipboard'],
  ['certification-assessment', 'Certifications', 'fa-solid fa-award'],
  ['projects', 'Projects', 'fa-solid fa-boxes-packing'],
  ['assign-project/:id', 'My Projects', 'fa fa-clipboard'],
];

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
        {PENDING.map(([path, title, icon]) => (
          <Route key={path} path={path} element={<ComingSoon title={title} icon={icon} />} />
        ))}
      </Route>

      <Route path="/dashboard" element={<Navigate to="/account/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
