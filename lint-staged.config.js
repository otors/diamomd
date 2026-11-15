export default {
  // --no-warn-ignored: a staged file ignored by ESLint (route-tree.gen.ts) would otherwise warn and fail --max-warnings=0.
  "*.{js,jsx,ts,tsx}": ["eslint --fix --max-warnings=0 --no-warn-ignored", "prettier --write"],
  "*.{json,md,yml,yaml,css,html}": "prettier --write",
};
