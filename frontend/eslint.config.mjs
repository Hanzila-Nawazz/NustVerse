import { FlatCompat } from "@eslint/eslintrc";
import { fileURLToPath } from "node:url";
import path from "node:path";
const compat = new FlatCompat({ baseDirectory: path.dirname(fileURLToPath(import.meta.url)) });
const config = [
  { ignores: [".next/**", "node_modules/**", "coverage/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  { rules: { "@typescript-eslint/no-explicit-any": "error", "no-eval": "error", "no-console": ["error", { allow: ["info", "error"] }], "no-restricted-syntax": ["error", { selector: "ExpressionStatement[directive='use client']", message: "API server modules only" }] } },
];

export default config;
