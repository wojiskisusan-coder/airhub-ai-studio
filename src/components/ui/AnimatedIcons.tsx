import React from 'react';
import { motion } from 'motion/react';

interface AnimIconProps {
  className?: string;
  active?: boolean;
}

export const AnimatedMessageIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
  active = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08, rotate: -4 }}
    whileTap={{ scale: 0.92 }}
    animate={active ? { y: [0, -1.5, 0] } : undefined}
    transition={{ duration: 0.45, ease: 'easeOut' }}
    aria-hidden="true"
  >
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    <motion.circle
      cx="9"
      cy="12"
      r="0.9"
      fill="currentColor"
      stroke="none"
      animate={active ? { opacity: [0.35, 1, 0.35], y: [0, -1.2, 0] } : { opacity: 0.8 }}
      transition={{ duration: 1.2, repeat: Infinity, delay: 0 }}
    />
    <motion.circle
      cx="12.2"
      cy="12"
      r="0.9"
      fill="currentColor"
      stroke="none"
      animate={active ? { opacity: [0.35, 1, 0.35], y: [0, -1.2, 0] } : { opacity: 0.8 }}
      transition={{ duration: 1.2, repeat: Infinity, delay: 0.2 }}
    />
    <motion.circle
      cx="15.4"
      cy="12"
      r="0.9"
      fill="currentColor"
      stroke="none"
      animate={active ? { opacity: [0.35, 1, 0.35], y: [0, -1.2, 0] } : { opacity: 0.8 }}
      transition={{ duration: 1.2, repeat: Infinity, delay: 0.4 }}
    />
  </motion.svg>
);

export const AnimatedStatusOrbitIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
  active = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08 }}
    whileTap={{ scale: 0.92 }}
    aria-hidden="true"
  >
    <motion.g
      animate={active ? { rotate: 360 } : undefined}
      transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
      style={{ originX: '12px', originY: '12px' }}
    >
      <path d="M12 2.5a9.5 9.5 0 0 1 8.5 5.2" />
      <path d="M20.5 16.3a9.5 9.5 0 0 1-8.5 5.2" />
      <path d="M3.5 16.3a9.5 9.5 0 0 1 0-8.6" />
    </motion.g>
    <motion.circle
      cx="12"
      cy="12"
      r="3.2"
      fill="currentColor"
      stroke="none"
      animate={active ? { scale: [1, 1.2, 1], opacity: [0.85, 1, 0.85] } : undefined}
      transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
    />
  </motion.svg>
);

export const AnimatedCommunitiesIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
  active = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08 }}
    whileTap={{ scale: 0.92 }}
    aria-hidden="true"
  >
    <motion.g
      animate={active ? { y: [-0.8, 0.4, -0.8] } : undefined}
      transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
    >
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 19.5c0-3 2.5-5 6-5s6 2 6 5" />
    </motion.g>
    <motion.g
      animate={active ? { x: [0, 0.9, 0] } : undefined}
      transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
    >
      <path d="M16 5.5a2.8 2.8 0 0 1 0 5.4" />
      <path d="M17.5 14.8c2.2.6 3.5 2.2 3.5 4.7" />
    </motion.g>
  </motion.svg>
);

export const AnimatedPhoneRingIcon: React.FC<AnimIconProps & { ringing?: boolean }> = ({
  className = 'w-5 h-5',
  active = false,
  ringing = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08, rotate: [-6, 6, -4, 0] }}
    whileTap={{ scale: 0.92 }}
    animate={
      ringing
        ? { rotate: [0, -14, 14, -10, 10, 0] }
        : active
        ? { rotate: [0, -6, 6, 0] }
        : undefined
    }
    transition={{ duration: ringing ? 0.6 : 0.45, repeat: ringing ? Infinity : 0, repeatDelay: 0.4 }}
    aria-hidden="true"
  >
    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    <motion.path
      d="M14.5 4.5a5 5 0 0 1 5 5"
      animate={{ opacity: active || ringing ? [0.2, 1, 0.2] : 0.65 }}
      transition={{ duration: 1.3, repeat: Infinity }}
    />
  </motion.svg>
);

export const AnimatedVideoCamIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08 }}
    whileTap={{ scale: 0.92 }}
    aria-hidden="true"
  >
    <rect x="2" y="6" width="14" height="12" rx="3" />
    <path d="M16 10l5-3v10l-5-3z" />
    <motion.circle
      cx="6.5"
      cy="9.5"
      r="1.1"
      fill="currentColor"
      stroke="none"
      animate={{ opacity: [0.35, 1, 0.35] }}
      transition={{ duration: 1.8, repeat: Infinity }}
    />
  </motion.svg>
);

export const AnimatedGlobeIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
  active = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08, rotate: 18 }}
    whileTap={{ scale: 0.92 }}
    animate={active ? { rotate: 360 } : undefined}
    transition={{ duration: active ? 16 : 0.3, repeat: active ? Infinity : 0, ease: 'linear' }}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9.5" />
    <ellipse cx="12" cy="12" rx="4.2" ry="9.5" />
    <path d="M2.8 12h18.4" />
  </motion.svg>
);

export const AnimatedQrMatrixIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08 }}
    whileTap={{ scale: 0.92 }}
    aria-hidden="true"
  >
    <rect x="3" y="3" width="6.5" height="6.5" rx="1.4" />
    <rect x="14.5" y="3" width="6.5" height="6.5" rx="1.4" />
    <rect x="3" y="14.5" width="6.5" height="6.5" rx="1.4" />
    <path d="M14.5 14.5h3v3h-3z" />
    <path d="M19.5 19.5h1.5" />
    <motion.line
      x1="2.5"
      x2="21.5"
      y1="12"
      y2="12"
      stroke="currentColor"
      strokeWidth={1.6}
      animate={{ y1: [5, 19, 5], y2: [5, 19, 5], opacity: [0.3, 0.95, 0.3] }}
      transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
    />
  </motion.svg>
);

export const AnimatedSettingsGearIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ rotate: 65, scale: 1.08 }}
    whileTap={{ scale: 0.9, rotate: 90 }}
    transition={{ type: 'spring', stiffness: 260, damping: 18 }}
    aria-hidden="true"
  >
    <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
    <circle cx="12" cy="12" r="3" />
  </motion.svg>
);

export const AnimatedThemeOrbIcon: React.FC<AnimIconProps & { isDark: boolean }> = ({
  className = 'w-5 h-5',
  isDark,
}) => (
  <motion.svg
    key={isDark ? 'sun' : 'moon'}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    initial={{ rotate: -45, scale: 0.8, opacity: 0.7 }}
    animate={{ rotate: 0, scale: 1, opacity: 1 }}
    whileHover={{ rotate: isDark ? 25 : -15, scale: 1.1 }}
    transition={{ type: 'spring', stiffness: 320, damping: 20 }}
    aria-hidden="true"
  >
    {isDark ? (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
      </>
    ) : (
      <>
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        <motion.path
          d="M19 3v2M18 4h2"
          animate={{ opacity: [0.3, 1, 0.3], scale: [0.9, 1.15, 0.9] }}
          transition={{ duration: 2, repeat: Infinity }}
        />
      </>
    )}
  </motion.svg>
);

export const AnimatedShieldLockIcon: React.FC<AnimIconProps> = ({
  className = 'w-4 h-4',
  active = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.1 }}
    aria-hidden="true"
  >
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <motion.path
      d="M9.5 12l1.8 1.8 3.6-3.8"
      animate={active ? { pathLength: [0.7, 1, 0.7] } : undefined}
      transition={{ duration: 2, repeat: Infinity }}
    />
  </motion.svg>
);

export const AnimatedSendPlaneIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ x: 2, y: -2, scale: 1.08 }}
    whileTap={{ x: 4, y: -4, scale: 0.9 }}
    transition={{ type: 'spring', stiffness: 360, damping: 20 }}
    aria-hidden="true"
  >
    <path d="m22 2-7 20-4-9-9-4Z" />
    <path d="M22 2 11 13" />
  </motion.svg>
);

export const AnimatedMicWaveIcon: React.FC<AnimIconProps & { recording?: boolean }> = ({
  className = 'w-5 h-5',
  recording = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08 }}
    whileTap={{ scale: 0.9 }}
    animate={recording ? { scale: [1, 1.14, 1] } : undefined}
    transition={{ duration: 0.9, repeat: recording ? Infinity : 0 }}
    aria-hidden="true"
  >
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10v1a7 7 0 0 0 14 0v-1" />
    <path d="M12 19v3" />
  </motion.svg>
);

export const AnimatedPaperclipIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ rotate: 14, scale: 1.08 }}
    whileTap={{ scale: 0.92 }}
    transition={{ type: 'spring', stiffness: 340, damping: 18 }}
    aria-hidden="true"
  >
    <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
  </motion.svg>
);

export const AnimatedSmileSparkIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
  active = false,
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ rotate: [-6, 6, 0], scale: 1.08 }}
    whileTap={{ scale: 0.92 }}
    animate={active ? { scale: [1, 1.08, 1] } : undefined}
    transition={{ duration: 0.5 }}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9.5" />
    <path d="M8 14.2s1.5 2.2 4 2.2 4-2.2 4-2.2" />
    <motion.circle
      cx="9"
      cy="9.8"
      r="0.8"
      fill="currentColor"
      stroke="none"
      animate={active ? { scaleY: [1, 0.2, 1] } : undefined}
      transition={{ duration: 1.8, repeat: Infinity }}
    />
    <circle cx="15" cy="9.8" r="0.8" fill="currentColor" stroke="none" />
  </motion.svg>
);

export const AnimatedSearchPulseIcon: React.FC<AnimIconProps> = ({
  className = 'w-5 h-5',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ scale: 1.08, rotate: -8 }}
    whileTap={{ scale: 0.92 }}
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="7.5" />
    <path d="m20.5 20.5-3.8-3.8" />
  </motion.svg>
);

export const AnimatedPlusFabIcon: React.FC<AnimIconProps> = ({
  className = 'w-6 h-6',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.4}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    whileHover={{ rotate: 90, scale: 1.06 }}
    whileTap={{ scale: 0.88 }}
    transition={{ type: 'spring', stiffness: 320, damping: 18 }}
    aria-hidden="true"
  >
    <path d="M12 5v14" />
    <path d="M5 12h14" />
  </motion.svg>
);

export const AnimatedSparklesIcon: React.FC<AnimIconProps> = ({
  className = 'w-4 h-4',
}) => (
  <motion.svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    animate={{ rotate: [0, 6, -6, 0], scale: [1, 1.08, 1] }}
    transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
    aria-hidden="true"
  >
    <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9Z" />
    <motion.path
      d="M19 16v3M17.5 17.5h3"
      animate={{ opacity: [0.35, 1, 0.35] }}
      transition={{ duration: 1.6, repeat: Infinity }}
    />
  </motion.svg>
);
