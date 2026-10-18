import { createCustomIcon } from "./create-custom-icon";

export const DiamomdDefaultColor = "#0AB1FF";
export const Diamomd = createCustomIcon(
  "Diamomd",
  [
    [
      "path",
      {
        d: "M0 8.60938L5.3964 3.21298L10.7929 8.60938H0ZM6.4571 2.85938H17.5429L12 8.40228L6.4571 2.85938ZM18.6036 3.21298L24 8.60938H13.2071L18.6036 3.21298ZM11.5 21.1094L0 9.60938H11.5V21.1094ZM12.5 9.60938H24L12.5 21.1094V9.60938Z",
      },
    ],
  ],
  { defaultColor: DiamomdDefaultColor },
);
