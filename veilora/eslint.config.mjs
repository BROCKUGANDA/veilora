import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

/** Flat ESLint config. Graduated rules: correctness first; `any` is a warning,
 *  reduced incrementally (baseline tracked in docs/hardening.md). */
export default tseslint.config(
  { ignores: [".next/**", "node_modules/**", "contracts/**", "next-env.d.ts", "test-results/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Compiler-oriented rules (refs/set-state-in-effect/purity/immutability) flag
      // intentional existing patterns; adopt incrementally. exhaustive-deps stays on.
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/purity": "off",
      "react-hooks/immutability": "off",
      "react-hooks/preserve-manual-memoization": "off",
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // The codebase uses the `let ok = false; try { ok = ... } catch {}` idiom;
      // the new no-useless-assignment rule false-positives on it.
      "no-useless-assignment": "off",
      "no-console": "warn",
    },
  },
  {
    files: ["scripts/**/*.mjs", "*.config.mjs", "vitest.config.ts", "playwright.config.ts"],
    languageOptions: {
      globals: { process: "readonly", console: "readonly", fetch: "readonly", __dirname: "readonly" },
    },
    rules: { "no-console": "off" },
  },
);
