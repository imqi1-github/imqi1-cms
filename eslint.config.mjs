import withNuxt from "./.nuxt/eslint.config.mjs";

export default withNuxt(
  // 全局忽略必须单独成对象：与 rules 同对象时 ignores 只作用于该对象
  {
    ignores: [
      "node_modules",
      "mini",
      // 独立 Electron 工程，自带 tsconfig 与构建链，不参与主仓库 lint/typecheck
      "desktop",
      // 测试期改写源码的临时副本（test/helpers/meta-switch.ts 运行时生成，载入后即删）
      "test/.tmp",
    ],
  },
  {
    rules: {
      // =========================
      // Vue / Nuxt 规范
      // =========================
      "vue/multi-word-component-names": "off",
      "vue/no-v-html": "off",

      // script setup / composition API
      "vue/component-name-in-template-casing": ["error", "PascalCase"],
      "vue/padding-line-between-blocks": ["error", "always"],
      "vue/require-default-prop": "off",
      "vue/html-self-closing": [
        "warn",
        {
          html: { void: "always", normal: "any", component: "any" },
          svg: "any",
        },
      ],

      // =========================
      // TypeScript 规范
      // =========================
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
        },
      ],

      // =========================
      // import 规范（项目结构稳定性）
      // =========================
      "import/order": [
        "error",
        {
          groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
          "newlines-between": "always",
        },
      ],
    },
  },
);
