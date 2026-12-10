import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: [
    ...(cloudflare.ignorePatterns ?? []),
    "vendor/**",
    ".cache/**",
    "site/dist/**",
    "site/public/**",
    "crates/**",
    "assets/**",
    "scripts/**",
    ".tmp-probe/**",
  ],
  globals: { WebSocketPair: "readonly" },
  rules: {
    "unicorn/no-useless-spread": "off",
    "quality/no-array-filter-map": "off",
    "typescript/array-type": "off",
    "oxc/no-accumulating-spread": "off",
    "unicorn/prefer-structured-clone": "off",
    "typescript/no-explicit-any": "off",
    "unicorn/prefer-string-replace-all": "off",
    "unicorn/no-hex-escape": "off",
    "unicorn/prefer-number-properties": "off",
    "unicorn/prefer-single-call": "off",
    "unicorn/prefer-at": "off",
    "no-control-regex": "off",
    "unicorn/catch-error-name": "off",
    "no-useless-escape": "off",
    "unicorn/prefer-top-level-await": "off",
    "typescript/use-unknown-in-catch-callback-variable": "off",
    "no-empty": ["error", { allowEmptyCatch: true }],
    "@nkzw/no-instanceof": "off",
    "quality/no-unsafe-dictionary-type": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/no-unsafe-member-access": "off",
    "typescript/no-unsafe-assignment": "off",
    "typescript/no-unsafe-call": "off",
    "import/no-namespace": "off",
    "quality/no-conditional-empty-object-spread": "off",
    "quality/no-known-value-widening": "off",
    "quality/no-chained-type-assertions": "off",
    "typescript/no-non-null-assertion": "off",
    "unicorn/consistent-function-scoping": "off",
    "unicorn/prefer-import-meta-properties": "off",
    "unicorn/numeric-separators-style": "off",
    curly: "off",
  },
  overrides: [
    {
      files: ["bin/**", "test/**"],
      rules: {
        "no-console": "off",
      },
    },
    {
      files: ["domain/**"],
      rules: {
        "typescript/no-unsafe-return": "off",
      },
    },
    {
      files: ["test/**"],
      rules: {
        "typescript/no-floating-promises": "off",
      },
    },
  ],
});
