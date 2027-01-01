import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { createGenerator } from 'unocss'
import config from '../uno.config'

// UnoCSS 检查（对应主站 scripts/tailwindcss-lint.ts）：
// ① 配置与样式约束（生成器可用、无手写 <style>、safelist/shortcut 可解析）
// ② 类名有效性（模板类名必须能解析为工具类/规则/shortcut 或白名单语义类）
// ③ 类名冲突（同一无条件类名列表里同属性不同值、重复类名）

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src')
const APP_VUE = path.join(SRC, 'App.vue')

const SIDES = ['top', 'right', 'bottom', 'left']
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left']

// 语义类（不生成工具类 CSS，仅作结构/预检测试类名）
const SEMANTIC_RE = /^(?:mk-(?:heading|paragraph|quote|list|code|image|divider|table-scroll|table|details|callout|card|simple-card|swiper|video)(?:__[a-z-]+)?(?:--[a-z-]+)?|entry-(?:text|list)(?:__[a-z-]+)?|btn-reset)$/
// md- 前缀会被小程序端 presetUni 当作响应式断点变体，导致 shortcut 失效
const MD_PREFIX_RE = /^md-/

function walk(dir, ext, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    if (fs.statSync(p).isDirectory()) walk(p, ext, out)
    else if (ext.test(name)) out.push(p)
  }
  return out
}

function lineAt(src, index) {
  let line = 1
  for (let i = 0; i < index; i++) if (src[i] === '\n') line++
  return line
}

function getTemplate(src) {
  const start = src.indexOf('<template')
  const end = src.lastIndexOf('</template>')
  if (start === -1 || end === -1 || end < start) return null
  const text = src.slice(start, end + '</template>'.length)
  // 保留换行符位置，注释内容替换成等长空白，避免误扫描且行号不偏移
  const cleaned = text.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' '))
  return { start, text: cleaned }
}

function splitTokens(text) {
  return text.split(/\s+/).filter(Boolean)
}

// 用 TypeScript AST 只取「类名位置」上的字符串字面量：
// 三元条件（如 info.platform === 'github'）与下标参数（ALIGN_CLS[... || 'left']）里的字符串不是类名。
// alwaysOn 为无论条件如何都会生效的类名，供冲突检查用。
function collectExpressionTokens(expr) {
  const empty = { all: [], alwaysOn: [] }
  let sourceFile
  try {
    sourceFile = ts.createSourceFile('class-expr.ts', `(${expr})`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  }
  catch {
    return empty
  }
  const stmt = sourceFile.statements[0]
  if (!stmt || !ts.isExpressionStatement(stmt)) return empty

  const tokenResult = (text) => {
    const tokens = splitTokens(text)
    return { all: tokens, alwaysOn: tokens }
  }
  const visit = (node) => {
    if (!node) return empty
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      return tokenResult(node.text)
    }
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
      return visit(node.expression)
    }
    if (ts.isArrayLiteralExpression(node)) {
      const all = []
      const alwaysOn = []
      for (const el of node.elements) {
        const r = visit(el)
        all.push(...r.all)
        alwaysOn.push(...r.alwaysOn)
      }
      return { all, alwaysOn }
    }
    if (ts.isConditionalExpression(node)) {
      const t = visit(node.whenTrue)
      const f = visit(node.whenFalse)
      return { all: [...t.all, ...f.all], alwaysOn: [] }
    }
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
        const r = visit(node.right)
        return { all: r.all, alwaysOn: [] }
      }
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
        const l = visit(node.left)
        const r = visit(node.right)
        return { all: [...l.all, ...r.all], alwaysOn: [] }
      }
      return empty
    }
    if (ts.isObjectLiteralExpression(node)) {
      const all = []
      for (const prop of node.properties) {
        if (ts.isPropertyAssignment(prop) && (ts.isStringLiteral(prop.name) || ts.isIdentifier(prop.name))) {
          all.push(...splitTokens(prop.name.text))
        }
      }
      return { all, alwaysOn: [] }
    }
    // 调用表达式、下标/成员访问、模板插值、条件比较等不当作类名
    return empty
  }
  return visit(stmt.expression)
}

function collectClassLists(file) {
  const src = fs.readFileSync(file, 'utf8')
  const tpl = getTemplate(src)
  if (!tpl) return []

  const lists = []
  const add = (tokens, index, alwaysOn) => {
    const cleaned = tokens.filter(t => t && !/[{}]/.test(t))
    if (cleaned.length) lists.push({ file, line: lineAt(src, tpl.start + index), tokens: cleaned, alwaysOn })
  }
  const addExpression = (expr, index) => {
    const r = collectExpressionTokens(expr)
    add(r.all, index, false)
    if (r.alwaysOn.length) add(r.alwaysOn, index, true)
  }

  const staticAttrs = /(?<![\w:-])(class|hover-class|placeholder-class|custom-class)\s*=\s*"([^"]*)"/g
  for (const m of tpl.text.matchAll(staticAttrs)) {
    const tokens = splitTokens(m[2])
    add(tokens, m.index, m[1] === 'class' || m[1] === 'custom-class')
  }
  const staticAttrsSingle = /(?<![\w:-])(class|hover-class|placeholder-class|custom-class)\s*=\s*'([^']*)'/g
  for (const m of tpl.text.matchAll(staticAttrsSingle)) {
    const tokens = splitTokens(m[2])
    add(tokens, m.index, m[1] === 'class' || m[1] === 'custom-class')
  }

  const boundAttrs = /(?<![\w:-])(?::|v-bind:)(class|hover-class|placeholder-class|custom-class)\s*=\s*"([^"]*)"/g
  for (const m of tpl.text.matchAll(boundAttrs)) {
    addExpression(m[2], m.index)
  }
  const boundAttrsSingle = /(?<![\w:-])(?::|v-bind:)(class|hover-class|placeholder-class|custom-class)\s*=\s*'([^']*)'/g
  for (const m of tpl.text.matchAll(boundAttrsSingle)) {
    addExpression(m[2], m.index)
  }

  return lists
}

function expandProperty(prop) {
  if (prop === 'padding') return SIDES.map(s => `padding-${s}`)
  if (prop === 'margin') return SIDES.map(s => `margin-${s}`)
  if (prop === 'border-radius') return CORNERS.map(c => `border-${c}-radius`)
  if (prop === 'border-width') return SIDES.map(s => `border-${s}-width`)
  if (prop === 'border-style') return SIDES.map(s => `border-${s}-style`)
  if (prop === 'border-color') return SIDES.map(s => `border-${s}-color`)
  if (prop === 'border') {
    return SIDES.flatMap(s => ['width', 'style', 'color'].map(k => `border-${s}-${k}`))
  }
  const side = prop.match(/^border-(top|right|bottom|left)$/)
  if (side) return ['width', 'style', 'color'].map(k => `border-${side[1]}-${k}`)
  if (prop === 'overflow') return ['overflow-x', 'overflow-y']
  if (prop === 'gap') return ['row-gap', 'column-gap']
  if (prop === 'inset') return SIDES
  if (prop === 'flex') return ['flex-grow', 'flex-shrink', 'flex-basis']
  if (prop === 'background') {
    return ['background-color', 'background-image', 'background-repeat', 'background-size', 'background-position']
  }
  if (prop === 'text-decoration') return ['text-decoration-line', 'text-decoration-color', 'text-decoration-style']
  return [prop]
}

function parseDeclarations(body) {
  const map = new Map()
  for (const piece of body.split(';')) {
    const idx = piece.indexOf(':')
    if (idx === -1) continue
    const prop = piece.slice(0, idx).trim()
    const value = piece.slice(idx + 1).trim()
    if (!prop || prop.startsWith('--')) continue
    // 主题 fontSize 规则故意发出 line-height:inherit，由 leading-* 覆盖，不算冲突
    if (prop === 'line-height' && value === 'inherit') continue
    for (const atom of expandProperty(prop)) map.set(atom, value)
  }
  return map
}

const generator = await createGenerator(config)

// 只统计作用在元素自身的声明：space-y-* 等以子/兄弟组合器选择子元素的规则不算自身冲突
function targetsSelf(selector) {
  if (typeof selector !== 'string') return false
  const cleaned = selector.replace(/\[[^\]]*\]/g, '').trim()
  return !/[\s>+~]/.test(cleaned)
}

const declarationCache = new Map()
async function declarationsOf(token) {
  if (!declarationCache.has(token)) {
    const parsed = await generator.parseToken(token)
    const map = new Map()
    if (parsed) {
      for (const item of parsed) {
        if (!targetsSelf(item[1])) continue
        const body = item[2]
        if (typeof body !== 'string') continue
        for (const [prop, value] of parseDeclarations(body)) map.set(prop, value)
      }
    }
    declarationCache.set(token, map)
  }
  return declarationCache.get(token)
}

async function main() {
  let errorCount = 0
  const report = []
  const error = (msg) => { errorCount++; report.push(`✗ ${msg}`) }

  const vueFiles = walk(SRC, /\.vue$/)
  const allVueSources = vueFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n')

  // ① 配置与样式约束
  try {
    await generator.generate(allVueSources, { preflights: true })
  }
  catch (e) {
    error(`UnoCSS 生成失败: ${e.message ?? e}`)
  }

  for (const file of vueFiles) {
    const rel = path.relative(ROOT, file)
    const src = fs.readFileSync(file, 'utf8')
    if (file !== APP_VUE && /<style[\s>]/.test(src)) {
      error(`样式 ${rel}: 页面/组件禁止手写 <style>，改用 UnoCSS 工具类`)
    }
  }

  const safelist = Array.isArray(config.safelist) ? config.safelist : []
  for (const token of safelist) {
    if (typeof token !== 'string') continue
    const parsed = await generator.parseToken(token)
    if (!parsed?.length) error(`配置 safelist 中的类名无法解析: "${token}"`)
  }
  for (const key of Object.keys(config.shortcuts ?? {})) {
    const parsed = await generator.parseToken(key)
    if (!parsed?.length) error(`配置 shortcut 无法解析: "${key}"`)
  }

  // 收集模板类名列表
  const allLists = []
  for (const file of vueFiles) {
    allLists.push(...collectClassLists(file))
  }

  // ② 类名有效性
  const checkedValidity = new Set()
  for (const list of allLists) {
    const rel = path.relative(ROOT, list.file)
    for (const token of list.tokens) {
      const key = `${rel}:${list.line}:${token}`
      if (checkedValidity.has(key)) continue
      checkedValidity.add(key)

      if (MD_PREFIX_RE.test(token)) {
        error(`类名 ${rel}:${list.line}  "${token}" 使用了 md- 前缀，会与响应式断点变体冲突（语义类请用 mk- 前缀）`)
        continue
      }
      if (SEMANTIC_RE.test(token)) continue
      const parsed = await generator.parseToken(token)
      if (!parsed?.length) {
        error(`类名 ${rel}:${list.line}  "${token}" 不是有效的 UnoCSS 类名（检查拼写 / 规则 / shortcut / safelist）`)
      }
    }
  }

  // ③ 类名冲突/重复
  for (const list of allLists) {
    if (!list.alwaysOn) continue
    const rel = path.relative(ROOT, list.file)
    const seen = new Set()
    for (const token of list.tokens) {
      if (seen.has(token)) {
        error(`类名 ${rel}:${list.line}  "${token}" 在同一类名列表中重复出现`)
      }
      seen.add(token)
    }
    const tokens = [...seen].filter(t => !MD_PREFIX_RE.test(t))
    for (let i = 0; i < tokens.length; i++) {
      const a = tokens[i]
      const declA = await declarationsOf(a)
      if (!declA.size) continue
      for (let j = i + 1; j < tokens.length; j++) {
        const b = tokens[j]
        const declB = await declarationsOf(b)
        if (!declB.size) continue
        const atoms = []
        for (const [prop, va] of declA) {
          if (!declB.has(prop)) continue
          const vb = declB.get(prop)
          if (va !== vb) atoms.push({ prop, va, vb })
        }
        if (atoms.length) {
          const first = atoms[0]
          const props = atoms.length > 1 ? `${first.prop} 等 ${atoms.length} 项` : first.prop
          error(`类名冲突 ${rel}:${list.line}  "${a}" 与 "${b}" 同时设置 ${props}（${first.va} vs ${first.vb}）\n    列表: ${list.tokens.join(' ')}`)
        }
      }
    }
  }

  console.log(`🎨 UnoCSS 检查：${vueFiles.length} 个 Vue 文件 + UnoCSS 配置（①配置/样式 ②类名有效 ③类名冲突）\n`)
  if (report.length) console.log(report.join('\n') + '\n')

  console.log('='.repeat(50))
  console.log(`📊 结果:  错误/冲突 ${errorCount} 处   警告 0 处`)
  if (errorCount === 0) console.log('  ✅ 无 UnoCSS 报错/警告/类名冲突')
  console.log('='.repeat(50))

  if (errorCount > 0) process.exitCode = 1
}

main().catch((e) => {
  console.error('❌ 扫描失败:', e.message)
  process.exit(1)
})
