import React from 'react';

interface AirHubLogoProps {
  className?: string;
  size?: number;
}

/**
 * AirHub brand emblem matching /public/icon.svg:
 * emerald-to-cyan gradient squircle with crisp white speech-wave hub mark.
 */
export const AirHubLogo: React.FC<AirHubLogoProps> = ({
  className = 'w-10 h-10',
  size,
}) => {
  const gradId = React.useId();
  const glossId = React.useId();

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
          x1="48"
          y1="32"
          x2="464"
          y2="480"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="52%" stopColor="#0d9488" />
          <stop offset="100%" stopColor="#06b6d4" />
        </linearGradient>
        <linearGradient
          id={glossId}
          x1="256"
          y1="0"
          x2="256"
          y2="280"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill={`url(#${gradId})`} />
      <rect
        x="14"
        y="14"
        width="484"
        height="484"
        rx="104"
        stroke="#ffffff"
        strokeOpacity="0.24"
        strokeWidth="8"
      />
      <path
        d="M116 14h280c57.4 0 104 46.6 104 104v74C418 232 340 250 256 250S94 232 12 192v-74C12 60.6 58.6 14 116 14z"
        fill={`url(#${glossId})`}
      />
      <path
        d="M256 112c-84 0-152 60.8-152 136 0 34.4 14.3 65.8 38 89.8L124 402l66.2-23.8c20.6 7.6 42.9 11.8 65.8 11.8 84 0 152-60.8 152-136s-68-142-152-142z"
        fill="#ffffff"
      />
      <path
        d="M196 276c21-24 41-36 60-36s39 12 60 36"
        stroke="#0d9488"
        strokeWidth="26"
        strokeLinecap="round"
      />
      <path
        d="M168 230c29-31 58-46 88-46s59 15 88 46"
        stroke="#10b981"
        strokeWidth="26"
        strokeLinecap="round"
      />
      <circle cx="256" cy="306" r="20" fill="#06b6d4" />
    </svg>
  );
};
