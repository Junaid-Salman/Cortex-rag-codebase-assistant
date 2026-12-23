import js from "@eslint/js";
import globals from "globals";
import { defineConfig } from "eslint/config";

export default defineConfig([
  // Committed measurement data and scratch scripts are not linted (Phase 5A, Q3). `web/` is left to Phase 5B.
  { ignores: ["node_modules/", "src/eval/results/", "src/eval/answers/", "Archieved/"] },
  {
    files: ["**/*.js"],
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
]);
