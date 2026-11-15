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
      // Without it, linting web and api files in one run (lint-staged) can't pick a tsconfig root.
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
  },
];
