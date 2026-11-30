import React from "react";

// The payment page's own marks, drawn in the app's icon style (ui.tsx Icon: 16 px grid, 1.75 stroke, round caps).

const svg = {
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const Mark = {
  /** The court's scales. */
  court: (p: React.SVGAttributes<SVGElement>) => (
    <svg {...svg} {...p}>
      <path d="M8 2v12M3.5 4.5h9M5.5 14h5" />
      <path d="M3.5 4.5L1.8 9a1.9 1.9 0 003.4 0z" />
      <path d="M12.5 4.5L10.8 9a1.9 1.9 0 003.4 0z" />
    </svg>
  ),
  /** A message crossing between chains. */
  cross: (p: React.SVGAttributes<SVGElement>) => (
    <svg {...svg} {...p}>
      <path d="M2 8h11" />
      <path d="M9.5 4.5L13 8l-3.5 3.5" />
    </svg>
  ),
  /** The step happening now: a ring around a dot. */
  now: (p: React.SVGAttributes<SVGElement>) => (
    <svg viewBox="0 0 16 16" aria-hidden="true" {...p}>
      <circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" strokeWidth="1.75" />
      <circle cx="8" cy="8" r="2.6" fill="currentColor" />
    </svg>
  ),
  /** A step that will not happen. */
  skip: (p: React.SVGAttributes<SVGElement>) => (
    <svg {...svg} {...p}>
      <path d="M4.5 8h7" />
    </svg>
  ),
};
