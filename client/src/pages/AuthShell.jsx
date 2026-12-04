import { Link } from 'react-router-dom';
import './gts-auth.css';

const IMG = '/front/images';

/** Shared split-screen frame of the legacy frontend auth pages (.logmain: image left, form right). */
export default function AuthShell({ children }) {
  return (
    <div className="gts-auth">
      <section className="logmain">
        <div className="logbg">
          <div className="logimg">
            <img src={`${IMG}/loginimg.jpg`} alt="GTS Dash" />
            <div className="imgtext">
              <p><span>JOIN GLOBAL COMMUNITY</span></p>
              <h2>Make money. From anywhere, anytime!</h2>
              <p>
                Enhance your happiness by attaining greater financial independence. Join our thriving community and
                effortlessly earn money securely from your desired location.
              </p>
            </div>
          </div>
          <div className="logtext">
            <div className="bg-white">{children}</div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function AuthFooterText() {
  return (
    <div className="text">
      By continuing, you agree to our <a href="#">Terms and Conditions</a> and <a href="#">Privacy Policy</a> Copyright ©{' '}
      {new Date().getFullYear()} <Link to="/">GTS Dash</Link>. All rights reserved
    </div>
  );
}
