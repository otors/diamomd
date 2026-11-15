// @ts-check
import { baseConfig } from "../../eslint.config.js";

export default [
  ...baseConfig,
  {
    ignores: ["dist/"],
  },
  {
    // Without it, linting files of several packages in one run (lint-staged) can't pick a tsconfig root.
    languageOptions: { parserOptions: { tsconfigRootDir: import.meta.dirname } },
  },
];
