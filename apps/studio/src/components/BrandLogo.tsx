import { useId } from "react";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * ExamSlice geometric brand mark:
 * A crisp exam sheet sliced diagonally by a luminous beam into nested parent/child blocks.
 */
export function BrandLogo({ size = 28, className }: BrandLogoProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const bgId = `es-bg-${uid}`;
  const beamId = `es-beam-${uid}`;
  const sheenId = `es-sheen-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0 select-none", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#274fee" />
          <stop offset="58%" stopColor="#3b5bff" />
          <stop offset="100%" stopColor="#4338ca" />
        </linearGradient>
        <linearGradient id={beamId} x1="6" y1="22" x2="30" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="55%" stopColor="#5eead4" />
          <stop offset="100%" stopColor="#ffffff" />
        </linearGradient>
        <linearGradient id={sheenId} x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Squircle base */}
      <rect width="36" height="36" rx="9.5" fill={`url(#${bgId})`} />
      <rect
        x="0.75"
        y="0.75"
        width="34.5"
        height="34.5"
        rx="8.75"
        stroke={`url(#${sheenId})`}
        strokeWidth="1.2"
      />

      {/* Upper sliced document block (Section / Parent Question) */}
      <path
        d="M9 10.2C9 9.095 9.895 8.2 11 8.2H25C26.105 8.2 27 9.095 27 10.2V12.4L9 19.1V10.2Z"
        fill="#ffffff"
        fillOpacity="0.96"
      />
      {/* Subtle text-line accent inside upper block */}
      <rect x="11.5" y="10.8" width="8.5" height="2" rx="1" fill="#274fee" fillOpacity="0.32" />

      {/* Precision diagonal slice beam */}
      <path
        d="M6.8 22.1L29.2 13.7"
        stroke={`url(#${beamId})`}
        strokeWidth="2.3"
        strokeLinecap="round"
      />

      {/* Lower nested child blocks (Question + Indented Sub-Question + Figure node) */}
      <path
        d="M9 23.6L19.4 19.7V26.2C19.4 27.084 18.684 27.8 17.8 27.8H11C9.895 27.8 9 26.905 9 25.8V23.6Z"
        fill="#ffffff"
        fillOpacity="0.88"
      />
      <rect x="21.4" y="19.2" width="5.6" height="8.6" rx="1.8" fill="#5eead4" fillOpacity="0.95" />
      {/* Tiny corner nesting bracket */}
      <circle cx="24.2" cy="23.5" r="1.2" fill="#0f172a" fillOpacity="0.55" />
    </svg>
  );
}
