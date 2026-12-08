import type { ReactNode } from "react";

type IconProps = {
  className?: string;
};

function SvgIcon({ children, className = "size-4" }: IconProps & { children: ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** 16 distinct gem/crystal SVG icons with varied cuts and facet patterns for anonymous collaborators. */
export const GEM_ICONS: ReadonlyArray<(props: IconProps) => ReactNode> = [
  // 1. Classic Brilliant Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M6 4h12l4 5-10 11L2 9l4-5Z" />
      <path d="M2 9h20M12 20L8 9l4-5 4 5-4 11Z" />
    </SvgIcon>
  ),
  // 2. Emerald / Octagon Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M7 3h10l4 4v10l-4 4H7l-4-4V7l4-4Z" />
      <path d="M9 7h6l2 2v6l-2 2H9l-2-2V9l2-2Z" />
    </SvgIcon>
  ),
  // 3. Marquise Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 2c4.5 4 6.5 7.5 6.5 10s-2 6-6.5 10c-4.5-4-6.5-7.5-6.5-10S7.5 6 12 2Z" />
      <path d="M12 2v20M5.5 12h13" />
    </SvgIcon>
  ),
  // 4. Pear / Teardrop Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 3c3.5 5 6 8.5 6 11.5a6 6 0 0 1-12 0C6 11.5 8.5 8 12 3Z" />
      <path d="M12 8l3 6.5-3 3.5-3-3.5L12 8Z" />
    </SvgIcon>
  ),
  // 5. Cushion Cut
  (props) => (
    <SvgIcon {...props}>
      <rect x="4" y="4" width="16" height="16" rx="5" />
      <path d="M12 4l4 8-4 8-4-8 4-8Z" />
      <path d="M4 12h16" />
    </SvgIcon>
  ),
  // 6. Heart Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 20s-7.5-4.8-8.5-9.5C2.8 7 5.2 4.5 8 4.5c1.8 0 3.2 1 4 2.3.8-1.3 2.2-2.3 4-2.3 2.8 0 5.2 2.5 4.5 6-1 4.7-8.5 9.5-8.5 9.5Z" />
      <path d="M12 10l-3 3 3 3 3-3-3-3Z" />
    </SvgIcon>
  ),
  // 7. Princess / Square Cut
  (props) => (
    <SvgIcon {...props}>
      <rect x="4" y="4" width="16" height="16" rx="1" />
      <path d="M4 4l16 16M20 4L4 20" />
      <rect x="8.5" y="8.5" width="7" height="7" />
    </SvgIcon>
  ),
  // 8. Hexagon Crystal
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 2l8 4.5v11L12 22l-8-4.5v-11L12 2Z" />
      <path d="M12 2v20M4 6.5l16 11M20 6.5l-16 11" />
    </SvgIcon>
  ),
  // 9. Trillion / Triangle Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 3L21 19H3L12 3Z" />
      <path d="M12 9l4.5 7.5h-9L12 9Z" />
      <path d="M12 3v6M3 19l4.5-2.5M21 19l-4.5-2.5" />
    </SvgIcon>
  ),
  // 10. Oval Cut
  (props) => (
    <SvgIcon {...props}>
      <ellipse cx="12" cy="12" rx="6.5" ry="9" />
      <ellipse cx="12" cy="12" rx="3" ry="5" />
      <path d="M12 3v4M12 17v4M5.5 12H9M15 12h3.5" />
    </SvgIcon>
  ),
  // 11. Radiant Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M7 3h10l3 3v12l-3 3H7l-3-3V6l3-3Z" />
      <path d="M4 6l16 12M20 6L4 18M12 3v18" />
    </SvgIcon>
  ),
  // 12. Asscher Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M7 3h10l4 4v10l-4 4H7l-4-4V7l4-4Z" />
      <rect x="7.5" y="7.5" width="9" height="9" />
      <path d="M3 7l4.5 4.5M21 7l-4.5 4.5M3 17l4.5-4.5M21 17l-4.5-4.5" />
    </SvgIcon>
  ),
  // 13. Baguette Cut
  (props) => (
    <SvgIcon {...props}>
      <rect x="7" y="3" width="10" height="18" rx="1" />
      <rect x="9.5" y="6" width="5" height="12" />
      <path d="M7 3l2.5 3M17 3l-2.5 3M7 21l2.5-3M17 21l-2.5-3" />
    </SvgIcon>
  ),
  // 14. Raw Crystal Cluster
  (props) => (
    <SvgIcon {...props}>
      <path d="M10 3l4 3v12l-4 3-4-3V6l4-3Z" />
      <path d="M14 9l4 2v7l-4 2" />
      <path d="M10 3v18M6 8h8" />
    </SvgIcon>
  ),
  // 15. Star / Compass Gem
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z" />
      <circle cx="12" cy="12" r="2.5" />
    </SvgIcon>
  ),
  // 16. Kite / Shield Cut
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 2l7 6-7 14L5 8l7-6Z" />
      <path d="M5 8h14M12 2v20" />
    </SvgIcon>
  ),
];

/** Deterministically selects a gem SVG icon for an anonymous user based on `clientId`. */
export function getAnonymousGemIcon(clientId: number, className?: string): ReactNode {
  const index = Math.abs(clientId) % GEM_ICONS.length;
  const Icon = GEM_ICONS[index];
  return <Icon className={className} />;
}
