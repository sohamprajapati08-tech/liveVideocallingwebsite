import { useId } from 'react';
import { Link } from 'react-router-dom';

export default function Logo({ small = false, asLink = true }) {
  const gradId = useId().replace(/:/g, '');
  const size = small ? 30 : 36;
  const content = (
    <>
      <span className={`brand-mark ${small ? 'brand-mark-sm' : ''}`} aria-hidden="true">
        <svg viewBox="0 0 64 64" width={size} height={size} fill="none">
          <defs>
            <linearGradient id={gradId} x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#8B5CF6" />
              <stop offset="50%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#06B6D4" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="16" fill="#0B132B" stroke={`url(#${gradId})`} strokeWidth="2.5" />
          <rect x="13" y="20" width="26" height="24" rx="7" fill={`url(#${gradId})`} />
          <path d="M41 27.5L51.5 21.5V42.5L41 36.5V27.5Z" fill="#60A5FA" />
          <circle cx="26" cy="32" r="4.5" fill="#050814" fillOpacity="0.88" />
          <circle cx="26" cy="32" r="2" fill="#E0F2FE" />
        </svg>
      </span>
      <span className="brand-logo-text">SP CONNECT</span>
    </>
  );

  if (!asLink) {
    return <span className="brand-logo">{content}</span>;
  }

  return (
    <Link className="brand-logo" to="/" aria-label="SP CONNECT home">
      {content}
    </Link>
  );
}
