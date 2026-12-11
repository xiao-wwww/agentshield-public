import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["vendor/**", "**/dist/**", "**/node_modules/**", "coverage/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["deployment/**/*.mjs", "services/**/*.mjs", "scripts/**/*.mjs", "apps/*/public/*.js"],
    rules: { "no-constant-condition": "error", "no-dupe-keys": "error", "no-unreachable": "error",
      "no-func-assign": "error", "no-unsafe-finally": "error", "no-async-promise-executor": "error" },
  },
  {
    files: ["**/*.ts"],
    rules: { "@typescript-eslint/consistent-type-imports": "error" },
  },
);
