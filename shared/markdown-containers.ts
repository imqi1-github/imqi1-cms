/**
 * `:::name ... :::` 自定义容器的行级识别规则，app 侧切分器与服务端纯文本转换共用。
 */
export const CONTAINER_NAME = "[a-zA-Z][a-zA-Z0-9-]*";
export const CONTAINER_OPEN_RE = new RegExp(`^:::(${CONTAINER_NAME})\\b`);
export const CONTAINER_CLOSE_RE = /^:::\s*$/;
/** 围栏代码块起始行：围栏内的 ::: 视为字面量 */
export const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})/;
