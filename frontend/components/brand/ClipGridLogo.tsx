import React from "react";

interface ClipGridLogoProps {
  className?: string;
  showWordmark?: boolean;
  size?: "sm" | "md" | "lg";
}

const sizeMap = {
  sm: { box: "h-7 w-7", text: "text-base" },
  md: { box: "h-8 w-8", text: "text-lg" },
  lg: { box: "h-10 w-10", text: "text-xl" },
};

export function ClipGridLogo({
  className = "",
  showWordmark = true,
  size = "md",
}: ClipGridLogoProps) {
  const dims = sizeMap[size];

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span
        className={`${dims.box} relative inline-flex items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 via-indigo-500 to-cyan-400 p-[1px] shadow-lg shadow-violet-500/20`}
        aria-hidden="true"
      >
        <span className="flex h-full w-full items-center justify-center rounded-[7px] bg-[#0b0b10]">
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4 text-white"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <rect
              x="4"
              y="2.5"
              width="16"
              height="5"
              rx="1.2"
              fill="currentColor"
              fillOpacity="0.95"
            />
            <rect
              x="4"
              y="9.5"
              width="16"
              height="6"
              rx="1.2"
              fill="#22d3ee"
              fillOpacity="0.9"
            />
            <rect
              x="4"
              y="17.5"
              width="10"
              height="4"
              rx="1.2"
              fill="#8b5cf6"
              fillOpacity="0.9"
            />
            <rect
              x="16"
              y="17.5"
              width="4"
              height="4"
              rx="1.2"
              fill="currentColor"
              fillOpacity="0.45"
            />
          </svg>
        </span>
      </span>
      {showWordmark && (
        <span
          className={`${dims.text} font-semibold tracking-tight text-zinc-100`}
        >
          Clip<span className="text-violet-400">Grid</span>
        </span>
      )}
    </span>
  );
}
