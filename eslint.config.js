import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import { defineConfig } from "eslint/config";

export default defineConfig([
  // Committed measurement data, scratch scripts and the web build output are not linted (Phase 5A, Q3).
  {
    ignores: [
      "node_modules/",
      "src/eval/results/",
      "src/eval/answers/",
      "Archieved/",
      "web/dist/",
      "web/node_modules/",
    ],
  },
  {
    // Node code: the API, CLI, eval and root scripts, plus web/vite.config.js. Browser code in web/src has its own block.
    files: ["**/*.js"],
    ignores: ["web/src/**"],
    plugins: { js },
    extends: ["js/recommended"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.node,
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Browser code (Phase 5B). ESLint 10 tracks JSX references itself, so no eslint-plugin-react. The react-hooks preset
    // has no `files` key, so it is spread inside this block to keep it off src/. Its v7 preset also enables the React
    // Compiler rules (refs, set-state-in-effect, purity, immutability) as errors.
    files: ["web/src/**/*.{js,jsx}"],
    plugins: { js, "react-refresh": reactRefresh },
    extends: ["js/recommended", reactHooks.configs.flat.recommended],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "react-refresh/only-export-components": "error",
    },
  },
]);
