import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import './gts-landing.css';
import { useLandingMotion } from './useLandingMotion.js';
import ThemeToggle from '../components/ThemeToggle.jsx';

const IMG = '/front/images';

export default function Landing() {
  const { user } = useAuth();
  const rootRef = useRef(null);
  useLandingMotion(rootRef);

  return (
    <div className="gts-landing" ref={rootRef}>
      <div className="heighthead" />

      {/* ===== Header ===== */}
      <header id="header" className="headerbg homeheader">
        <div className="topbar">
          <div className="centertext">
            Now earning money is on your fingertips! Explore with GTS
          </div>
          <div className="tophead">
            {user ? (
              <Link className="custom-link" to="/dashboard">
                Dashboard
              </Link>
            ) : (
              <>
                <Link className="custom-link" to="/login">
                  Login
                </Link>
                <Link className="custom-link" to="/register">
                  Register
                </Link>
              </>
            )}
          </div>
        </div>
        <div className="topheader">
          <div className="logo">
            <Link to="/">
              <img src="/brand/logo.svg" alt="GTS Dash" />
            </Link>
          </div>
          <div className="navicon">
            <span />
          </div>
          <div className="topmenu">
            <ul>
              <li className="dropdown">
                <a href="#" className="dropdown-toggle">
                  Dash Associate
                </a>
                <div className="dropdown-menu">
                  <a className="dropdown-item" href="#">Dash Associate at GTS</a>
                  <a className="dropdown-item" href="#">Defining a Dash Associate</a>
                  <a className="dropdown-item" href="#">How are Tasks Assigned?</a>
                  <a className="dropdown-item" href="#">The Perks of Being a Dash Associate</a>
                  <a className="dropdown-item" href="#">Who is Eligible to Become a Dash Associate?</a>
                  <a className="dropdown-item" href="#">How to Get Started – No Formal Qualifications Required</a>
                </div>
              </li>
              <li className="nav-item">
                <a className="nav-link" href="#">FAQ</a>
              </li>
              <li className="nav-item">
                <a className="nav-link" href="#">Contact US</a>
              </li>
            </ul>
          </div>
          <ThemeToggle className="l-theme" />
        </div>
      </header>

      {/* ===== Home banner ===== */}
      <div className="homeslider">
        <div className="item">
          <img src={`${IMG}/banner.jpg`} alt="banner" />
          <div className="slide">
            <div className="col-md-6">
              <div className="btitle">Join the World with us</div>
              <div className="bcontent">
                <p>Work from anywhere in the world.</p>
                {user ? (
                  <Link to="/dashboard" className="morebtn bg-white">Dashboard</Link>
                ) : (
                  <>
                    <Link to="/register" className="morebtn border-white text-white">Signup</Link>{' '}
                    <Link to="/login" className="morebtn bg-white">Login</Link>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ===== We are GTS ===== */}
      <section className="wearebg">
        <div className="container">
          <div className="row">
            <div className="col-md-6 leftsec fonts">
              <p><small>JOIN GLOBAL COMMUNITY</small></p>
              <h2>We are GTS</h2>
              <p>
                GTS Dash is an online hub for project collaborators seeking to participate in various
                projects in the text, audio, video, and image categories. Collaborators can sign up
                and select from a variety of projects, each offering different payments as benefits
              </p>
              <a href="#" className="morebtn">Read more</a>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Make money ===== */}
      <section className="communitybg">
        <div className="container">
          <div className="row">
            <div className="col-md-6 leftsec">
              <p><small>JOIN GLOBAL COMMUNITY</small></p>
              <h2>Make money. From anywhere, anytime!</h2>
              <p>
                Enhance your happiness by attaining greater financial independence. Join our thriving
                community and effortlessly earn money securely from your desired location.
              </p>
              <Link to="/register" className="morebtn border-white text-white">Signup</Link>{' '}
              <Link to="/login" className="morebtn bg-white">Login</Link>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Flexible work ===== */}
      <section className="wearebg flexible">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-md-6">
              <div className="leftimg1">
                <img src={`${IMG}/flexible.png`} alt="GTS" />
              </div>
            </div>
            <div className="col-md-6 leftsec">
              <p><small>WORK FROM ANYWHERE</small></p>
              <h2>Flexible Work <span>Opportunities</span></h2>
              <p>
                Join our global work-from-home opportunities: varied projects, from short surveys to
                long-term endeavors. Utilize your social media interest, mobile device proficiency,
                linguistics degree, online research skills, or passion for multimedia. Find the
                perfect fit among our diverse options.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Weekly payments ===== */}
      <section className="communitybg weekly">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-md-6 leftsec">
              <p><small>GET PAID WEEKLY</small></p>
              <h2>Generate income through micro tasking.</h2>
              <p>
                After successfully completing your work and gaining client approval, you can
                conveniently receive regular and secure payments.
              </p>
              <ul>
                <li>Secure payment providers like Paypal &amp; Payoneer</li>
                <li>Weekly payments</li>
                <li>Decide for yourself when you get paid.</li>
              </ul>
            </div>
            <div className="col-md-6">
              <img src={`${IMG}/weekly-cut.png`} alt="GTS" />
            </div>
          </div>
        </div>
      </section>

      {/* ===== Taskers counting ===== */}
      <section className="wearebg flexible">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-md-6 leftsec">
              <p><small>JOIN GLOBAL COMMUNITY</small></p>
              <h2>Meet entrepreneurial <span>taskers like you.</span></h2>
              <p>Join a community of 240,000+ taskers.</p>
            </div>
            <div className="col-md-6">
              <div className="counting">
                <ul>
                  <li><span>240,000+ <small>Total Taskers</small></span></li>
                  <li><span>$15M <small>Total Earnings</small></span></li>
                  <li><span>90+ <small>Countries</small></span></li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Find great work ===== */}
      <section className="communitybg weekly">
        <div className="container">
          <div className="greadbg">
            <div className="row align-items-center">
              <div className="col-md-6">
                <div className="gimg">
                  <img src={`${IMG}/great.jpg`} alt="GTS" />
                </div>
              </div>
              <div className="col-md-6 findtext p-5">
                <h3>Find great work</h3>
                <p>
                  Discover work-from-home options: surveys, projects, social media, mobile skills,
                  linguistics degree, online research, multimedia passion. Find your fit.
                </p>
                <ul>
                  <li>Work from anywhere.</li>
                  <li>Use your skills.</li>
                  <li>Get paid, earn money.</li>
                </ul>
                <Link to="/register" className="morebtn bg-white">Explore</Link>{' '}
                <a href="#" className="morebtn border-0 text-white">How it works?</a>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Do tasks, get paid ===== */}
      <section className="wearebg flexible">
        <div className="container">
          <div className="row">
            <div className="col-md-12 leftsec text-center">
              <p><small>JOIN GLOBAL COMMUNITY</small></p>
              <h2>Do tasks, get paid. <span>It’s that simple</span></h2>
              <p>Join a community of 240,000+ taskers.</p>
            </div>
          </div>
          <div className="row">
            <div className="col-md-4 text-center">
              <div className="wbox bg-white">
                <div className="img"><img src={`${IMG}/boximg1.jpg`} alt="GTS" /></div>
                <div className="p-3">
                  <h5>Learn Easily</h5>
                  <p>Learn how to do tasks with our quick online courses or free hands-on training</p>
                </div>
              </div>
            </div>
            <div className="col-md-4 text-center">
              <div className="wbox bg-white">
                <div className="img"><img src={`${IMG}/boximg2.jpg`} alt="GTS" /></div>
                <div className="p-3">
                  <h5>Complete Tasks</h5>
                  <p>Work on tasks from projects you’ve unlocked</p>
                </div>
              </div>
            </div>
            <div className="col-md-4 text-center">
              <div className="wbox bg-white">
                <div className="img"><img src={`${IMG}/boximg3.jpg`} alt="GTS" /></div>
                <div className="p-3">
                  <h5>Get Paid Weekly</h5>
                  <p>Get paid fast via PayPal or AirTM based on your quality &amp; number of tasks completed</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Safe and secure ===== */}
      <section className="communitybg sefebg">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-md-6">
              <img src={`${IMG}/safe-cut.png`} alt="GTS" />
            </div>
            <div className="col-md-6 safetext text-white">
              <div className="row">
                <div className="col-md-12 starbox">
                  <p>SAFETY FIRST <img src={`${IMG}/star.png`} alt="GTS" height="24" /></p>
                  <h2>Safe and Secure</h2>
                  <p>
                    Join our global work-from-home opportunities: varied projects, from short surveys
                    to long-term endeavors. Utilize your social media interest, mobile device
                    proficiency, linguistics degree, online research skills, or passion for
                    multimedia. Find the perfect fit among our diverse options.
                  </p>
                </div>
              </div>
              <div className="row">
                <div className="col-md-6">
                  <img src={`${IMG}/icon1.png`} alt="GTS" />
                  <h5>Pay with confidence</h5>
                  <p>
                    Experience safe and secure payments across 39+ currencies with the Milestone
                    Payments system. Ensure satisfaction with the work before releasing payments.
                  </p>
                </div>
                <div className="col-md-6">
                  <img src={`${IMG}/icon2.png`} alt="GTS" />
                  <h5>24/7 Support</h5>
                  <p>
                    We're committed to providing assistance whenever you need it. Our dedicated
                    representatives are available round the clock, 24/7, to address any concerns or
                    queries you may have.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Download app ===== */}
      <section className="wearebg appsec">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-md-6 leftsec">
              <p><small>Get Started With Your Dream Earnings</small></p>
              <h2>Download The Mobile App <span>Now</span></h2>
              <a
                href="https://play.google.com/store/apps/details?id=com.dashgts"
                className="button-style"
                target="_blank"
                rel="noreferrer"
              >
                <img src={`${IMG}/app.png`} alt="GTS" width="130" />
                <img src={`${IMG}/gpay.png`} width="130" alt="GTS" />
              </a>
            </div>
            <div className="col-md-6 text-center">
              <div className="mobileimg">
                <img src={`${IMG}/mobile.png`} alt="GTS" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== What makes us different ===== */}
      <section className="communitybg different">
        <div className="container">
          <div className="row align-items-center">
            <div className="col-md-6 leftsec">
              <p><small>JOIN GLOBAL COMMUNITY</small></p>
              <h2>What makes us different?</h2>
              <p>
                Dash offers a unique combination of diverse, high-quality tasks, a supportive
                community, and reliable payments.
              </p>
              <Link to="/register" className="morebtn border-white text-white">Join Now</Link>
            </div>
            <div className="col-md-6 safetext text-white">
              <div className="row">
                <div className="col-md-6">
                  <img src={`${IMG}/icon3.png`} alt="GTS" />
                  <h5>+1 Million Microtasks</h5>
                  <p>Unlock endless job opportunities with microtasking, and earn money anytime, anywhere in the world.</p>
                </div>
                <div className="col-md-6">
                  <img src={`${IMG}/icon4.png`} alt="GTS" />
                  <h5>+50K HitApps</h5>
                  <p>We are one of the UHRS providers with the highest HitApp availability. Benefit from our partner platform.</p>
                </div>
              </div>
              <div className="row">
                <div className="col-md-6">
                  <img src={`${IMG}/icon5.png`} alt="GTS" />
                  <h5>+230K Solved Support Tickets</h5>
                  <p>
                    Need help? Our dedicated helpdesk is 24/7 available to quickly resolve any issues
                    or requests you may have, whether you prefer to connect with our community or a
                    support agent. We’re committed to taking care of.
                  </p>
                </div>
                <div className="col-md-6">
                  <img src={`${IMG}/icon6.png`} alt="GTS" />
                  <h5>ISO Certified Since</h5>
                  <p>We have been providing a high-quality and safe working environment for over 15 years and comply with international safety standards.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Data collection hub ===== */}
      <section className="wearebg flexible">
        <div className="container">
          <div className="row">
            <div className="col-md-12 leftsec text-center">
              <p><small>Data Collection Opportunities Await You</small></p>
              <h2>Welcome to Our Data Collection Hub</h2>
              <div style={{ color: 'var(--pink)' }}>
                <h3>Discover Lucrative Data Collection Projects</h3>
              </div>
            </div>
            <div style={{ marginTop: 20, fontSize: 16 }}>
              <p>
                At Globose Technology Solutions (GTS), we recognize the critical role of precise and
                thorough data. Explore a multitude of data collection projects tailored to your skills
                and expertise. Whether you're an experienced data collector or embarking on your
                journey, discover abundant opportunities with us.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Workplace (mobile slider) ===== */}
      <section className="communitybg different">
        <div className="container">
          <div className="row">
            <div className="col-md-12 leftsec text-center">
              <p><small>THE PLACE WHERE IT ALL HAPPENS</small></p>
              <h2>Workplace</h2>
              <p>No matter where you are or how much time you have, you’re guaranteed to find the right job for you.</p>
              <a href="#" className="morebtn bg-white">Work on your smartphone</a>{' '}
              <a href="#" className="morebtn border-white text-white">Work on your desktop or notebook</a>
            </div>
          </div>
          <div className="slider1">
            {['mobile1', 'mobile2', 'mobile3', 'mobile1', 'mobile2'].map((m, i) => (
              <div className="item" key={i}>
                <img src={`${IMG}/${m}.png`} alt="banner" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ===== Right job (itemslide) ===== */}
      <section className="wearebg flexible">
        <div className="container">
          <div className="row">
            <div className="col-md-12 leftsec text-center">
              <p><small>THE PLACE WHERE IT ALL HAPPENS</small></p>
              <h2>Discover a platform that <br />always has the right job for you</h2>
              <p>No matter where you are or how much time you have, you’re guaranteed to find the right job for you.</p>
            </div>
          </div>
          <div className="itemslide">
            <div className="item">
              <div className="wbox bg-white">
                <div className="img"><img src={`${IMG}/iconbg1.jpg`} alt="GTS" /></div>
                <div className="p-3">
                  <h5>Find the right Job</h5>
                  <p>No matter where you are or how much time you have, you’re guaranteed to find the right job for you.</p>
                </div>
              </div>
            </div>
            <div className="item">
              <div className="wbox bg-white">
                <div className="img"><img src={`${IMG}/iconbg2.jpg`} alt="GTS" /></div>
                <div className="p-3">
                  <h5>Never miss a job</h5>
                  <p>Activate push notifications in the GTS app and we’ll immediately let you know when a new job is available. That way, you’ll never miss an opportunity!</p>
                </div>
              </div>
            </div>
            <div className="item">
              <div className="wbox bg-white">
                <div className="img"><img src={`${IMG}/iconbg3.jpg`} alt="GTS" /></div>
                <div className="p-3">
                  <h5>Your account balance always in sight</h5>
                  <p>You can easily track what you’ve earned and how much of it is available for payment.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== GTS Dash CTA ===== */}
      <section className="communitybg different">
        <div className="container">
          <div className="row">
            <div className="col-md-12 leftsec text-center">
              <p><small>JOIN GLOBAL COMMUNITY</small></p>
              <h2>GTS Dash</h2>
              <p>Experience the benefits of <span>Dashfirsthand</span> by signing up today and trying it out for yourself!</p>
              <Link to="/register" className="morebtn border-white text-white">Signup</Link>{' '}
              <Link to="/login" className="morebtn bg-white">Login</Link>
            </div>
          </div>
        </div>
      </section>

      {/* ===== Footer ===== */}
      <footer className="footerbg innerfooter">
        <div className="container">
          <div className="fmenu">
            <div className="fbox">
              <h5>Solutions</h5>
              <ul>
                <li><a href="#">Transcription</a></li>
                <li><a href="#">Surveys</a></li>
                <li><a href="#">Translations</a></li>
                <li><a href="#">Speech Emotion <br /> Recognition (SER)</a></li>
              </ul>
            </div>
            <div className="fbox">
              <h5>Our Jobs</h5>
              <ul>
                <li><a href="#">Image Data Archivist</a></li>
                <li><a href="#">Video Data Compilation Specialist</a></li>
                <li><a href="#">Speech Data Repository Coordinator</a></li>
                <li><a href="#">Textual Data Harvesting Executive</a></li>
              </ul>
            </div>
            <div className="fbox">
              <h5>Our Company</h5>
              <ul>
                <li><a href="#">Contact</a></li>
                <li><a href="#">Services</a></li>
                <li><a href="#">Privacy Policy</a></li>
                <li><a href="#">Cookie Policy</a></li>
                <li><a href="#">Privacy Statement</a></li>
              </ul>
            </div>
            <div className="fbox">
              <h5>Modern Slavery Policy</h5>
              <ul>
                <li><a href="#">Environment, Social, <br /> and Governance</a></li>
                <li><a href="#">Manage My Data</a></li>
                <li><a href="#">Cookies Settings</a></li>
              </ul>
            </div>
            <div className="fbox" style={{ borderLeft: '1px solid #a4a6aaec' }}>
              <h5>Global Locations</h5>
              <h5>India</h5>
              <ul>
                <li>TC-321-325, R-Tech Capital</li>
                <li>Highstreet, Phool Bagh,</li>
                <li>Bhiwadi, Alwar (RJ.)- 301019</li>
              </ul>
              <h5>China</h5>
              <ul>
                <li>13A Wing king Bldg.</li>
                <li>No 29 Jian She 6th Rd,</li>
                <li>Guangzhou 510060 China.</li>
              </ul>
            </div>
            <div className="fbox">
              <br /><br />
              <h5>USA</h5>
              <ul>
                <li>Global Technology AI Solutions</li>
                <li>Corp 8 The Green, STE 4508 Dover,</li>
                <li>DE 19901, United States</li>
              </ul>
            </div>
          </div>

          <div className="fbottom">
            <div className="fleft d-flex">
              <h6>GLOBOSE TECHNOLOGY SOLUTIONS PRIVATE LIMITED</h6>
              <ul className="d-flex">
                <li><a href="#">Privacy Policy</a></li>
                <li><a href="#">Terms &amp; Conditions</a></li>
                <li><a href="#">Legal Policy</a></li>
              </ul>
            </div>
            <div className="fright">
              <ul className="d-flex">
                <li><a href="https://www.facebook.com/GloboseTechnologySolutions/"><i className="fa-brands fa-facebook-f" /></a></li>
                <li><a href="https://twitter.com/GTS_AI/">𝕏</a></li>
                <li><a href="https://www.instagram.com/gts_ai_data/"><i className="fa-brands fa-instagram" /></a></li>
                <li><a href="https://www.linkedin.com/company/gtsaidata/"><i className="fa-brands fa-linkedin-in" /></a></li>
                <li><a href="https://gts.ai/"><i className="fa-brands fa-google" /></a></li>
                <li><a href="https://www.youtube.com/@gtsaidata7850"><i className="fa-brands fa-youtube" /></a></li>
              </ul>
            </div>
          </div>
          <div>
            <p>All rights are reserved © {new Date().getFullYear()}</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
