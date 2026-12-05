import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

/** Shown while an admin is signed in as a user (Admin → User List → "Login as user"). */
export default function ImpersonationBanner() {
  const { impersonation, stopImpersonating } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  if (!impersonation) return null;
  const back = async () => {
    setBusy(true);
    const to = await stopImpersonating();
    navigate(to, { replace: true });
  };
  const { target, expired } = impersonation;
  return (
    <div className={`dm-imp${expired ? ' is-expired' : ''}`} role="status">
      <i className={`fa-solid ${expired ? 'fa-clock' : 'fa-user-secret'}`} aria-hidden="true" />
      <span className="dm-imp-text">
        {expired ? (
          <>This “sign in as user” session has ended.</>
        ) : (
          <>
            You’re signed in as <strong>{target.name || target.email}</strong>
            <span className="dm-imp-email"> ({target.email})</span>. Changes you make are saved to this account.
          </>
        )}
      </span>
      <button type="button" className="dm-imp-btn" onClick={back} disabled={busy}>
        <i className="fa-solid fa-arrow-left" aria-hidden="true" /> {busy ? 'Returning…' : 'Return to admin'}
      </button>
    </div>
  );
}
