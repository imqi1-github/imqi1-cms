import { textblockTypeInputRule } from "@tiptap/core";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { VueNodeViewRenderer } from "@tiptap/vue-3";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { createLowlight } from "lowlight";

import CodeBlockNodeView from "~/components/markdown-editor/CodeBlockNodeView.vue";
import { parseCodeFenceInfo } from "~/utils/markdownWidgets";

const lowlight = createLowlight({
  bash,
  c,
  cpp,
  css,
  ini,
  java,
  javascript,
  json,
  markdown,
  php,
  python,
  sql,
  typescript,
  xml,
  yaml,
});

export const CodeBlockLowlightWithLang = CodeBlockLowlight.extend({
  addInputRules() {
    return [
      ...(this.parent?.() ?? []),
      textblockTypeInputRule({
        find: /^(?:`{3}|~{3})([\w#-]+\+[^\s`]+)\s$/,
        type: this.type,
        getAttributes: match => ({ language: match[1] }),
      }),
    ];
  },
  addNodeView() {
    return VueNodeViewRenderer(CodeBlockNodeView);
  },
}).configure({
  // tiptap-markdown 用 language 原样回写围栏，高亮时才分离文件名。
  lowlight: {
    ...lowlight,
    registered: (info: string) => lowlight.registered(parseCodeFenceInfo(info).language),
    highlight: (info: string, code: string) => lowlight.highlight(parseCodeFenceInfo(info).language, code),
  },
});
