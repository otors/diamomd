import { createCustomIcon } from "./create-custom-icon";

export const DiamomdBrokenDefaultColor = "#648CFF";
export const DiamomdBroken = createCustomIcon(
  "DiamomdBroken",
  [
    ["path", { d: "M322.737 365.769L286.014 348.122L252.822 459.656L322.737 365.769Z" }],
    ["path", { d: "M238.698 283.883L339.686 364.357L322.737 398.947L512 208.351H300.138L238.698 283.883Z" }],
    [
      "path",
      { d: "M1.41235 208.351L238.698 447.655L255.647 329.767L210.45 288.824L254.234 214.704L255.647 208.351H1.41235Z" },
    ],
    ["path", { d: "M301.55 186.468L511.294 187.174L405.363 77.7573L331.917 151.878L301.55 186.468Z" }],
    ["path", { d: "M0 186.468L217.512 187.174L108.05 77.0518L0 186.468Z" }],
    ["path", { d: "M136.298 74.2275L262.003 201.998L279.658 175.879L243.641 149.76L276.833 74.2275H136.298Z" }],
    ["path", { d: "M369.346 70.6979L314.968 52.3442L278.246 135.642L369.346 70.6979Z" }],
  ],
  { defaultColor: DiamomdBrokenDefaultColor, viewBox: "0 0 512 512" },
);
