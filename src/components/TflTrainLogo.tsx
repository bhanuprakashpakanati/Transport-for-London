import React from 'react';

interface LondonTrainLogoProps {
  className?: string;
  size?: number;
}

/**
 * Custom London Underground train emblem combining a front-facing Tube train
 * silhouette with TfL red/blue transit accents for SignalBox.
 */
export const LondonTrainLogo: React.FC<LondonTrainLogoProps> = ({
  className = '',
  size = 32,
}) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center select-none shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-xs"
      >
        {/* Outer crest / tunnel arch backdrop */}
        <rect x="2" y="2" width="60" height="60" rx="16" fill="#0019A8" />
        <rect
          x="3.5"
          y="3.5"
          width="57"
          height="57"
          rx="14.5"
          stroke="#ffffff"
          strokeOpacity="0.18"
          strokeWidth="1.5"
        />

        {/* Subtle tunnel arch ring behind train */}
        <path
          d="M12 46V27C12 16 21 9 32 9C43 9 52 16 52 27V46"
          stroke="#E32017"
          strokeWidth="3.5"
          strokeLinecap="round"
        />

        {/* Rails / tracks in perspective */}
        <path
          d="M17 55L23 47M47 55L41 47"
          stroke="#93C5FD"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M20 51.5H44"
          stroke="#93C5FD"
          strokeOpacity="0.7"
          strokeWidth="1.8"
          strokeLinecap="round"
        />

        {/* Classic curved-roof London Tube train body */}
        <path
          d="M18 24C18 16.5 24 12.5 32 12.5C40 12.5 46 16.5 46 24V42C46 44.8 43.8 47 41 47H23C20.2 47 18 44.8 18 42V24Z"
          fill="#F8FAFC"
        />

        {/* Iconic TfL Red front lower fascia */}
        <path
          d="M18 33H46V42C46 44.8 43.8 47 41 47H23C20.2 47 18 44.8 18 42V33Z"
          fill="#E32017"
        />

        {/* Roof destination display box */}
        <rect x="24.5" y="15" width="15" height="3.8" rx="1.6" fill="#0F172A" />
        <rect x="27" y="16.2" width="10" height="1.4" rx="0.7" fill="#FACC15" />

        {/* Split front cab windscreens */}
        <rect x="20.5" y="21" width="9.5" height="9" rx="2" fill="#0F172A" />
        <rect x="34" y="21" width="9.5" height="9" rx="2" fill="#0F172A" />
        {/* Windscreen reflections */}
        <path
          d="M22 23.5L24.5 22M35.5 23.5L38 22"
          stroke="#60A5FA"
          strokeOpacity="0.7"
          strokeWidth="1.4"
          strokeLinecap="round"
        />

        {/* Centre cab door pillar & blue waist stripe */}
        <rect x="31" y="21" width="2" height="11" rx="1" fill="#CBD5E1" />
        <rect x="18" y="31.2" width="28" height="2.4" fill="#0019A8" />

        {/* Mini roundel badge on front nose */}
        <circle cx="32" cy="39.5" r="3.2" fill="#FFFFFF" />
        <rect x="27.5" y="38.5" width="9" height="2" rx="0.8" fill="#0019A8" />

        {/* Dual glowing headlights */}
        <circle cx="22.5" cy="40.5" r="2.3" fill="#FEF08A" />
        <circle cx="41.5" cy="40.5" r="2.3" fill="#FEF08A" />

        {/* Buffer / coupler */}
        <rect x="27" y="46.5" width="10" height="2.2" rx="1" fill="#334155" />
      </svg>
    </div>
  );
};
