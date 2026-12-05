import { useTheme } from '../lib/theme.js';

/** Sun/moon button that flips light <-> dark. Icons are in the FREE Font Awesome set (works on public pages too). */
export default function ThemeToggle({ className = 'dm-icon-btn' }) {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className={`${className} dm-theme-toggle`} onClick={toggle} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
      <i className={theme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon'} aria-hidden="true" />
    </button>
  );
}

const OPTIONS = [
  { value: 'light', icon: 'fa-solid fa-sun', label: 'Light' },
  { value: 'dark', icon: 'fa-solid fa-moon', label: 'Dark' },
  { value: 'system', icon: 'fa-solid fa-desktop', label: 'System' },
];

/** Three-way Light / Dark / System picker (profile menu). */
export function ThemeChoice() {
  const { preference, setPreference } = useTheme();
  return (
    <div className="dm-theme-choice" role="radiogroup" aria-label="Appearance">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={preference === o.value}
          className={preference === o.value ? 'active' : ''}
          onClick={() => setPreference(o.value)}
        >
          <i className={o.icon} aria-hidden="true" />
          {o.label}
        </button>
      ))}
    </div>
  );
}
