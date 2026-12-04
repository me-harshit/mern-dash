import { useEffect } from 'react';

/** Elements that fade up as they scroll into view (2026 landing redesign). */
const REVEAL = [
  '.gts-landing section .leftsec',
  '.gts-landing section .row > [class*="col-"]:not(.leftsec)',
  '.gts-landing .wbox',
  '.gts-landing .counting li',
  '.gts-landing .greadbg',
  '.gts-landing .fbox',
].join(',');

/** "240,000+" / "$15M" / "90+" → animate the number part, keep prefix/suffix. */
function countUp(el, duration = 1400) {
  const m = el.firstChild?.nodeType === 3 ? el.firstChild.nodeValue.match(/^(\D*)([\d,.]+)(.*)$/) : null;
  if (!m) return;
  const [, pre, num, post] = m;
  const target = Number(num.replace(/,/g, ''));
  const grouped = num.includes(',');
  const start = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - start) / duration);
    const v = Math.round(target * (1 - Math.pow(1 - p, 3)));
    el.firstChild.nodeValue = `${pre}${grouped ? v.toLocaleString('en-US') : v}${post}`;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Scroll animations for the landing page: reveal-on-scroll, a header that turns solid once you scroll,
 * and the stats counting up. Everything is skipped when the user prefers reduced motion.
 */
export function useLandingMotion(rootRef) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const onScroll = () => root.classList.toggle('is-scrolled', window.scrollY > 40);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    if (reduce || !('IntersectionObserver' in window)) return () => window.removeEventListener('scroll', onScroll);

    const els = [...root.querySelectorAll(REVEAL)];
    els.forEach((el) => {
      const siblings = [...el.parentElement.children];
      el.classList.add('lr');
      el.style.setProperty('--lr-i', Math.max(0, siblings.indexOf(el)) % 4);
    });
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('lr-in');
          if (e.target.matches('.counting li')) e.target.querySelectorAll(':scope > span').forEach((s) => countUp(s));
          io.unobserve(e.target);
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -40px 0px' }
    );
    els.forEach((el) => io.observe(el));
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, [rootRef]);
}
