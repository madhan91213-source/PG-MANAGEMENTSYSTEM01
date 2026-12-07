import React from 'react';

export default function RentmateEmblem({ size = 58 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* House roof & walls */}
      <path
        d="M14 44L50 18L86 44"
        stroke="#115826"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M23 39V76M77 39V76"
        stroke="#115826"
        strokeWidth="6"
        strokeLinecap="round"
      />
      {/* 4-pane window */}
      <rect x="43" y="34" width="5.5" height="5.5" rx="1" fill="#5cb531" />
      <rect x="51.5" y="34" width="5.5" height="5.5" rx="1" fill="#5cb531" />
      <rect x="43" y="42" width="5.5" height="5.5" rx="1" fill="#5cb531" />
      <rect x="51.5" y="42" width="5.5" height="5.5" rx="1" fill="#5cb531" />
      {/* Bed & sleeping person */}
      <path
        d="M32 51V73M68 62V73M32 67H68"
        stroke="#115826"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="40.5" cy="58" r="3.6" fill="#115826" />
      <path
        d="M46 61.5H62C65.2 61.5 67.5 63.6 67.5 66.2V67H46V61.5Z"
        fill="#115826"
      />
      {/* Green curved ground */}
      <path
        d="M14 82C36 74.5 64 74.5 86 81.5"
        stroke="#5cb531"
        strokeWidth="4.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

const SIZE_MAP = {
  xs: { outer: 22, icon: 12 },
  sm: { outer: 32, icon: 18 },
  md: { outer: 68, icon: 36 },
  lg: { outer: 112, icon: 58 },
};

export function RentmateSpinner({ size = 'md', label }) {
  const dims = SIZE_MAP[size] || SIZE_MAP.md;

  return (
    <span
      className={`rm-spinner-container rm-spinner-container--${size}`}
      role={label ? 'status' : undefined}
      aria-label={label || 'Loading'}
    >
      <span
        className={`rm-spinner-wrap rm-spinner-wrap--${size}`}
        style={{ width: dims.outer, height: dims.outer }}
      >
        <span className="rm-spinner-ring" aria-hidden="true" />
        <span className="rm-spinner-circle">
          <RentmateEmblem size={dims.icon} />
        </span>
      </span>
      {label && <span className="muted small">{label}</span>}
    </span>
  );
}
