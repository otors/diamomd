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

/** 16 distinct animal SVG icons for anonymous collaborators. */
export const ANIMAL_ICONS: ReadonlyArray<(props: IconProps) => ReactNode> = [
  // 1. Cat
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 5c2.5 0 4.5.8 5.5 2L19 4l1 5c.6 1 .9 2.2.9 3.5 0 4.1-3.6 7.5-8.9 7.5S3.1 16.6 3.1 12.5c0-1.3.3-2.5.9-3.5L5 4l1.5 3C7.5 5.8 9.5 5 12 5Z" />
      <path d="M9 12v.5M15 12v.5M10.5 15.5c.8.6 2.2.6 3 0" />
    </SvgIcon>
  ),
  // 2. Dog
  (props) => (
    <SvgIcon {...props}>
      <path d="M6 9c-2 0-3 1.5-3 3.5S4 16 5.5 16c.5 2.3 3 4 6.5 4s6-1.7 6.5-4c1.5 0 2.5-1.5 2.5-3.5S20 9 18 9c-.7-2.5-3-4-6-4S6.7 6.5 6 9Z" />
      <path d="M9 11.5v.5M15 11.5v.5M10.5 15h3l-1.5 1.5Z" />
    </SvgIcon>
  ),
  // 3. Fox
  (props) => (
    <SvgIcon {...props}>
      <path d="M4 4l4 4c1.2-.6 2.6-1 4-1s2.8.4 4 1l4-4-1 7c1 1.5 1 3.5 0 5-1.5 2.2-4.2 4-7 4s-5.5-1.8-7-4c-1-1.5-1-3.5 0-5L4 4Z" />
      <path d="M9 13v.5M15 13v.5M11 16.5h2" />
    </SvgIcon>
  ),
  // 4. Owl
  (props) => (
    <SvgIcon {...props}>
      <path d="M6 5l2 2c1.2-.6 2.6-1 4-1s2.8.4 4 1l2-2v7c0 4.4-2.7 8-6 8s-6-3.6-6-8V5Z" />
      <circle cx="9.5" cy="11.5" r="1.5" />
      <circle cx="14.5" cy="11.5" r="1.5" />
      <path d="M12 13.5l-1 1.5h2l-1-1.5Z" />
    </SvgIcon>
  ),
  // 5. Bear
  (props) => (
    <SvgIcon {...props}>
      <circle cx="6" cy="7" r="2.5" />
      <circle cx="18" cy="7" r="2.5" />
      <circle cx="12" cy="13" r="7" />
      <path d="M9.5 11.5v.5M14.5 11.5v.5M10.5 15.5c.8.6 2.2.6 3 0" />
    </SvgIcon>
  ),
  // 6. Rabbit
  (props) => (
    <SvgIcon {...props}>
      <path d="M8 10V4.5a1.5 1.5 0 0 1 3 0V9M13 9V4.5a1.5 1.5 0 0 1 3 0V10" />
      <circle cx="12" cy="14.5" r="5.5" />
      <path d="M10 13.5v.5M14 13.5v.5M11 16.5h2" />
    </SvgIcon>
  ),
  // 7. Frog
  (props) => (
    <SvgIcon {...props}>
      <circle cx="7.5" cy="8" r="2.5" />
      <circle cx="16.5" cy="8" r="2.5" />
      <path d="M4.5 14c0-3 3.4-5 7.5-5s7.5 2 7.5 5-3.4 5.5-7.5 5.5S4.5 17 4.5 14Z" />
      <path d="M8.5 15c1.8 1.2 5.2 1.2 7 0" />
    </SvgIcon>
  ),
  // 8. Penguin
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 4c-3.5 0-6 2.8-6 7v4c0 2.8 2.7 5 6 5s6-2.2 6-5v-4c0-4.2-2.5-7-6-7Z" />
      <path d="M9.5 10v.5M14.5 10v.5M10.5 12.5l1.5 1.5 1.5-1.5" />
    </SvgIcon>
  ),
  // 9. Panda
  (props) => (
    <SvgIcon {...props}>
      <circle cx="6.5" cy="6.5" r="2" />
      <circle cx="17.5" cy="6.5" r="2" />
      <circle cx="12" cy="13" r="6.5" />
      <ellipse cx="9.5" cy="12" rx="1.3" ry="1.8" />
      <ellipse cx="14.5" cy="12" rx="1.3" ry="1.8" />
      <path d="M10.5 16h3" />
    </SvgIcon>
  ),
  // 10. Koala
  (props) => (
    <SvgIcon {...props}>
      <circle cx="5.5" cy="11" r="3" />
      <circle cx="18.5" cy="11" r="3" />
      <circle cx="12" cy="13" r="6" />
      <ellipse cx="12" cy="14" rx="1.5" ry="2" />
      <path d="M9.5 11.5v.5M14.5 11.5v.5" />
    </SvgIcon>
  ),
  // 11. Lion
  (props) => (
    <SvgIcon {...props}>
      <path d="M12 3l2 2 2.8-.5.8 2.7 2.4 1.5-.8 2.7 1.3 2.5-2 2-.2 2.8-2.8.5-2 2-2.5-1.3-2.5 1.3-2-2-2.8-.5-.2-2.8-2-2 1.3-2.5-.8-2.7 2.4-1.5.8-2.7L10 5l2-2Z" />
      <circle cx="12" cy="12.5" r="4.5" />
      <path d="M10.5 12v.5M13.5 12v.5M11 14.5h2" />
    </SvgIcon>
  ),
  // 12. Wolf
  (props) => (
    <SvgIcon {...props}>
      <path d="M5 4l3.5 3.5c1.1-.3 2.3-.5 3.5-.5s2.4.2 3.5.5L19 4l-.5 7.5 1.5 3-3 4.5-5 1.5-5-1.5-3-4.5 1.5-3L5 4Z" />
      <path d="M9.5 12v.5M14.5 12v.5M11 16h2" />
    </SvgIcon>
  ),
  // 13. Deer
  (props) => (
    <SvgIcon {...props}>
      <path d="M7 4v4l2 2M17 4v4l-2 2M5 6h2M17 6h2" />
      <path d="M8 10h8l1.5 4.5L12 20l-5.5-5.5L8 10Z" />
      <path d="M10 13.5v.5M14 13.5v.5" />
    </SvgIcon>
  ),
  // 14. Duck
  (props) => (
    <SvgIcon {...props}>
      <path d="M7 11a5 5 0 0 1 10 0v2c0 3.3-2.2 6-5 6s-5-2.7-5-6v-2Z" />
      <path d="M15 13h4.5c.6 0 .8.8.3 1.2L17 16" />
      <path d="M10.5 10.5v.5" />
    </SvgIcon>
  ),
  // 15. Octopus
  (props) => (
    <SvgIcon {...props}>
      <path d="M6 12a6 6 0 1 1 12 0c0 1.5-.5 2.5-1 3.5" />
      <path d="M7 15.5c-.5 1-1 2.5 0 3.5M10 16v3.5M14 16v3.5M17 15.5c.5 1 1 2.5 0 3.5" />
      <path d="M10 11v.5M14 11v.5" />
    </SvgIcon>
  ),
  // 16. Fish
  (props) => (
    <SvgIcon {...props}>
      <path d="M18 12c-2.5-4-6.5-5.5-10-4-1.5.7-2.8 1.8-4 4 1.2 2.2 2.5 3.3 4 4 3.5 1.5 7.5 0 10-4Z" />
      <path d="M18 12l3-3v6l-3-3Z" />
      <path d="M8.5 11.5v.5" />
    </SvgIcon>
  ),
];

/** Deterministically selects an animal SVG icon for an anonymous user based on `clientId`. */
export function getAnonymousAnimalIcon(clientId: number, className?: string): ReactNode {
  const index = Math.abs(clientId) % ANIMAL_ICONS.length;
  const Icon = ANIMAL_ICONS[index];
  return <Icon className={className} />;
}
