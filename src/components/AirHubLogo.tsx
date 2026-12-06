import React from 'react';

interface AirHubLogoProps {
  className?: string;
  size?: number;
}

/**
 * Approved AirHub brand emblem matching /public/icon.svg:
 * deep obsidian rounded tile, emerald-to-cyan gradient chat bubble,
 * and integrated zero-trust padlock.
 */
export const AirHubLogo: React.FC<AirHubLogoProps> = ({
  className = 'w-10 h-10',
  size,
}) => {
  const gradId = React.useId();
  const bgId = React.useId();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      width={size}
      height={size}
      className={className}
      aria-label="AirHub Logo"
      role="img"
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="0"
          y1="0"
          x2="512"
          y2="512"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
        <linearGradient
          id={bgId}
          x1="0"
          y1="0"
          x2="512"
          y2="512"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#111827" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="112" fill={`url(#${bgId})`} />
      <rect
        x="20"
        y="20"
        width="472"
        height="472"
        rx="96"
        stroke={`url(#${gradId})`}
        strokeWidth="12"
        strokeOpacity="0.45"
      />
      <path
        d="M256 96C163.2 96 88 164.6 88 249.2c0 39.2 16.2 75 42.8 102.1L112 416l68.4-24.2c23.1 9.5 48.7 14.8 75.6 14.8 92.8 0 168-68.6 168-153.2C424 164.6 348.8 96 256 96z"
        fill={`url(#${gradId})`}
      />
      <rect x="200" y="232" width="112" height="92" rx="20" fill="#0f172a" />
      <path
        d="M222 232v-24c0-18.8 15.2-34 34-34s34 15.2 34 34v24"
        stroke="#0f172a"
        strokeWidth="20"
        strokeLinecap="round"
      />
      <circle cx="256" cy="272" r="12" fill="#10b981" />
      <rect x="251" y="276" width="10" height="22" rx="5" fill="#10b981" />
    </svg>
  );
};
