// @ts-check
import { baseConfig } from "../../eslint.config.js";

export default [
  ...baseConfig,
  {
    ignores: ["dist/"],
  },
  {
    // Without it, linting web and shared files in one run (lint-staged) can't pick a tsconfig root.
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
  },
];
