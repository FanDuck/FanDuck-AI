import React, { useId } from "react";

interface SolisLogoProps {
  size?: number;
}

/**
 * Minimalist geometric FanDuck mark (matches build/icon.png 1:1):
 * Matte obsidian squircle + crisp geometric duck silhouette + warm amber beak & emerald origami wing.
 */
export const SolisLogo: React.FC<SolisLogoProps> = ({ size = 30 }) => {
  const uid = useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      style={{ flexShrink: 0 }}
      aria-label="FanDuck AI"
    >
      <defs>
        <linearGradient id={`fd-bg-${uid}`} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#16191e" />
          <stop offset="100%" stopColor="#0d0f13" />
        </linearGradient>
      </defs>
      {/* Matte obsidian squircle */}
      <rect
        x="0.75"
        y="0.75"
        width="38.5"
        height="38.5"
        rx="10.5"
        fill={`url(#fd-bg-${uid})`}
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="1.35"
      />
      {/* Warm amber rounded beak */}
      <rect x="25.5" y="14.2" width="7.2" height="4.1" rx="1.6" fill="#fbbf24" />
      <polygon points="25.5,14.2 30.2,14.2 25.5,18.3" fill="#fbbf24" />
      {/* Clean duck body + upturned tail */}
      <rect x="8" y="20" width="21.6" height="11.4" rx="5.7" fill="#f4f5f7" />
      <polygon points="8,25.6 8,19 14.5,20.8" fill="#f4f5f7" />
      {/* Duck head + smooth neck tangent */}
      <circle cx="21.7" cy="15.8" r="6.8" fill="#f4f5f7" />
      <ellipse cx="21" cy="20.6" rx="6.1" ry="4.1" fill="#f4f5f7" />
      {/* Emerald folded wing with diagonal mint origami facet */}
      <rect x="13.2" y="22.4" width="12.4" height="6.4" rx="3.2" fill="#10b981" />
      <polygon points="13.2,25.6 13.2,22.4 16.8,22.4" fill="#34d399" />
      {/* Minimalist eye + catchlight */}
      <circle cx="23.5" cy="15" r="1.35" fill="#0e1013" />
      <circle cx="24" cy="14.55" r="0.38" fill="#ffffff" />
    </svg>
  );
};
