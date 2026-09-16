// @ts-check
import { baseConfig } from "../../eslint.config.js";
import globals from "globals";

export default [
  ...baseConfig,
  {
    ignores: ["dist/"],
  },
  {
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
];
