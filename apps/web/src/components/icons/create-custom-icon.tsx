import type { LucideIconNode } from "lucide-react";
import * as React from "react";

export type CustomIconProps = React.ComponentPropsWithoutRef<"svg"> & {
  /** The title provides an accessible short text description to the SVG */
  title?: string;
  /** Hex color or color name or "default" to use the default hex for each icon */
  color?: string;
  /** The size of the Icon. */
  size?: string | number;
};

export type CustomIconOptions = {
  /** Color used when `color="default"` is passed */
  defaultColor?: string;
  /** Defaults to "0 0 24 24" */
  viewBox?: string;
};

export function createCustomIcon(
  name: string,
  iconNode: LucideIconNode[],
  { defaultColor, viewBox = "0 0 24 24" }: CustomIconOptions = {},
) {
  const Icon = React.forwardRef<SVGSVGElement, CustomIconProps>(function CustomIcon(
    { title = name, color = "currentColor", size = 24, children, ...others },
    ref,
  ) {
    if (color === "default" && defaultColor) {
      color = defaultColor;
    }

    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        fill={color}
        viewBox={viewBox}
        ref={ref}
        {...others}
      >
        <title>{title}</title>
        {iconNode.map(([tag, attrs], i) => React.createElement(tag, { key: i, ...attrs }))}
        {children}
      </svg>
    );
  });

  Icon.displayName = name;
  return Icon;
}
