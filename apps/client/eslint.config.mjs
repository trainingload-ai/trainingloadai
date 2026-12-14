import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import nextPlugin from "@next/eslint-plugin-next";
import importPlugin from "eslint-plugin-import";
import reactHooksPlugin from "eslint-plugin-react-hooks";

const nextCoreWebVitalsConfig = nextPlugin.flatConfig?.coreWebVitals;
const { name: _nextCoreName, ...nextCoreWebVitals } =
  nextCoreWebVitalsConfig ?? {};

export default [
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".next-dev/**",
      ".next-coach-e2e/**",
      "playwright-report/**",
      "test-results/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
  {
    files: ["**/*.{js,cjs,mjs,jsx,ts,tsx}"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
      import: importPlugin,
      "react-hooks": reactHooksPlugin,
    },
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "lucide-react",
              message:
                "lucide-react is retired. Use HugeIcon from @/components/ui/huge-icon with named icons from @hugeicons/core-free-icons.",
            },
            {
              name: "@radix-ui/react-icons",
              message:
                "@radix-ui/react-icons is retired. Use HugeIcon from @/components/ui/huge-icon with named icons from @hugeicons/core-free-icons.",
            },
            {
              name: "@hugeicons/core-free-icons",
              importNames: [
                "SparklesIcon",
                "MagicWand01Icon",
                "MagicWand02Icon",
                "StarsIcon",
              ],
              message:
                "Sparkle/magic-wand/stars icons are permanently forbidden. Use semantic icons such as BubbleChatIcon, AiChat02Icon, CrownIcon, or PuzzleIcon instead.",
            },
          ],
          patterns: [
            {
              group: ["lucide-react/*"],
              message:
                "lucide-react is retired. Use HugeIcon from @/components/ui/huge-icon with named icons from @hugeicons/core-free-icons.",
            },
          ],
        },
      ],
    },
  },
  nextCoreWebVitals,
];
