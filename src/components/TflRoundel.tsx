import React from 'react';

interface TubeRoundelProps {
  className?: string;
  size?: number;
  label?: string;
}

export const TubeRoundel: React.FC<TubeRoundelProps> = ({
  className = '',
  size = 32,
  label,
}) => {
  return (
    <div
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-xs"
      >
        {/* TfL Red Circle with hollow center */}
        <circle
          cx="50"
          cy="50"
          r="41"
          stroke="#E32017"
          strokeWidth="18"
          fill="none"
        />
        {/* TfL Blue Crossbar */}
        <rect
          x="3"
          y="39"
          width="94"
          height="22"
          rx="1"
          fill="#0019A8"
        />
        {label ? (
          <text
            x="50"
            y="55"
            fill="#FFFFFF"
            fontSize="10"
            fontWeight="bold"
            fontFamily="sans-serif"
            textAnchor="middle"
            letterSpacing="0.8"
          >
            {label}
          </text>
        ) : (
          <text
            x="50"
            y="54"
            fill="#FFFFFF"
            fontSize="8.5"
            fontWeight="800"
            fontFamily="sans-serif"
            textAnchor="middle"
            letterSpacing="0.6"
          >
            UNDERGROUND
          </text>
        )}
      </svg>
    </div>
  );
};
