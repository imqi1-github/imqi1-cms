const ESCAPED_CODE_CHARS = new Set(["$", "(", ")", "[", "]", "{", "}", "<", ">", ";", "`", "'"]);

export interface JsonLiteralEscapeState {
  inString: boolean;
  escaped: boolean;
}

export function createJsonLiteralEscapeState(): JsonLiteralEscapeState {
  return { inString: false, escaped: false };
}

/** 只转义 JSON 字符串内的代码特征标点，避免备份正文触发杀软静态规则；JSON.parse 可无损还原。 */
export function escapeJsonLiterals(chunk: string, state: JsonLiteralEscapeState = createJsonLiteralEscapeState()): string {
  let output = "";

  for (const char of chunk) {
    if (!state.inString) {
      output += char;
      if (char === '"') state.inString = true;
      continue;
    }

    if (state.escaped) {
      output += char;
      state.escaped = false;
      continue;
    }

    if (char === "\\") {
      output += char;
      state.escaped = true;
      continue;
    }

    if (char === '"') {
      output += char;
      state.inString = false;
      continue;
    }

    if (ESCAPED_CODE_CHARS.has(char)) {
      output += `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`;
      continue;
    }

    output += char;
  }

  return output;
}

export function stringifyBackupFile(value: unknown, space: number | string = 2): string {
  return escapeJsonLiterals(JSON.stringify(value, null, space));
}
