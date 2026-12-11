#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
import { join, posix, resolve, relative } from 'node:path'
import { DetailValidationError, pluginDetails } from '../../tools/lib/plugin-details.mjs'

const ROOT = resolve(import.meta.dirname, '../..')
const PLUGINS = join(ROOT, 'plugins')
const SCENES = 'tools/preview-svg/examples'
const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024
const EMBEDDED_BRAND_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+=*$/i
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const FORBIDDEN_ELEMENTS = new Set(['text', 'foreignObject', 'script', 'style', 'animate', 'animateTransform', 'animateMotion', 'set'])

const failures = []

function fail(pkg, message) {
  failures.push(`${pkg}: ${message}`)
}

function elementAttributes(raw) {
  const attributes = new Map()
  let end = 0
  for (const match of raw.matchAll(/\s+([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/gy)) {
    const [, name, doubleQuoted, singleQuoted] = match
    if (attributes.has(name)) throw new DetailValidationError(`SVG 属性 ${name} 重复`)
    attributes.set(name, doubleQuoted ?? singleQuoted)
    end = match.index + match[0].length
  }
  if (raw.slice(end).trim()) throw new DetailValidationError('SVG 属性格式无效')
  return attributes
}

function svgElements(source) {
  const markup = source.replace(/^\uFEFF/, '').replace(/^<\?xml\s+[^?]*\?>/, '')
  const tokens = /<!--(?:(?!--)[\s\S])*-->|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([A-Za-z_][\w:.-]*)((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>|([^<]+)/gy
  const elements = []
  const ancestors = []
  let end = 0
  for (const match of markup.matchAll(tokens)) {
    const [token, closing, name, raw, text] = match
    end = match.index + token.length
    if (!name) {
      if (!ancestors.length && (text?.trim() || token.startsWith('<![CDATA['))) {
        throw new DetailValidationError('SVG 根元素之外存在内容')
      }
      continue
    }
    if (closing) {
      if (raw.trim() || ancestors.pop() !== name) throw new DetailValidationError(`SVG 闭合标签 ${name} 无效`)
      continue
    }
    if (!ancestors.length && elements.length) throw new DetailValidationError('SVG 包含多个根元素')
    const selfClosing = raw.endsWith('/')
    const attributes = elementAttributes(selfClosing ? raw.slice(0, -1) : raw)
    elements.push({ name, attributes })
    if (!selfClosing) ancestors.push(name)
  }
  if (end !== markup.length || ancestors.length || !elements.length) throw new DetailValidationError('SVG 文档格式无效')
  return elements
}

function checkMarker(pkg, image, label, svg) {
  const marker = /^<!-- preview-svg: (\S+) -->/.exec(svg)?.[1]
  const source = marker && posix.normalize(marker)
  if (source && (!source.startsWith(`${SCENES}/`) || !source.endsWith('.py')
      || !statSync(join(ROOT, source), { throwIfNoEntry: false })?.isFile())) {
    fail(pkg, `${label} 的来源标记 ${marker} 不是 ${SCENES}/ 下的现有脚本`)
  }
  if (!/^docs\/preview(?:\.[^/]+)?\.svg$/i.test(image)) return
  const expected = [pkg, pkg.replace(/^dsh-/, '')].map(name => `${SCENES}/${name}.py`)
    .find(path => existsSync(join(ROOT, path)))
  if (expected && !source) fail(pkg, `${label} 应保留生成脚本 ${expected} 的来源标记`)
}

function checkImage(pkg, image) {
  const path = join(PLUGINS, pkg, image)
  const label = relative(ROOT, path)
  if (!/\.svg$/i.test(image)) throw new DetailValidationError(`${label} 应为 SVG 文件`)
  if (statSync(path).size > DEFAULT_MAX_IMAGE_BYTES) {
    console.warn(`! ${label} 超过 DSH 默认的单图 5 MiB 上限，请核对目标实例的配图上限`)
  }
  const svg = readFileSync(path, 'utf8')
  checkMarker(pkg, image, label, svg)
  let elements
  try {
    elements = svgElements(svg)
  } catch (error) {
    if (!(error instanceof DetailValidationError)) throw error
    fail(pkg, `${label}: ${error.message}`)
    return
  }
  const { name: root, attributes: canvas } = elements[0]
  const namespace = root.includes(':') ? `xmlns:${root.split(':')[0]}` : 'xmlns'
  if (root.split(':').at(-1) !== 'svg' || canvas.get(namespace) !== SVG_NAMESPACE) {
    fail(pkg, `${label} 的根元素应为 SVG`)
    return
  }
  if (canvas.get('width') !== '640' || canvas.get('height') !== '300'
      || !/^0\s+0\s+640\s+300$/.test(canvas.get('viewBox')?.trim() ?? '')) {
    fail(pkg, `${label} 不是 640×300 SVG 画布`)
  }
  for (const { name, attributes } of elements) {
    const element = name.split(':').at(-1)
    if (FORBIDDEN_ELEMENTS.has(element)) fail(pkg, `${label} 含 ${element} 元素`)
    for (const [attribute, value] of attributes) {
      if (/^on[a-z]+$/i.test(attribute)) fail(pkg, `${label} 含事件处理属性`)
      if ((attribute === 'href' || attribute === 'xlink:href') && !value.startsWith('#')
          && !(element === 'image' && EMBEDDED_BRAND_IMAGE.test(value))) {
        fail(pkg, `${label} 含外部引用`)
      }
      for (const [, url] of value.matchAll(/url\(([^)]*)\)/gi)) {
        if (!url.trim().replace(/^["']/, '').startsWith('#')) fail(pkg, `${label} 含外部引用`)
      }
    }
  }
}

function checkPackage(dir) {
  const details = [...pluginDetails(join(PLUGINS, dir))]
  if (!details.some(({ locale, detail }) => locale === 'locale/en.json' && detail)) {
    fail(dir, '请在 locale/en.json 指定 meta.detail，避免回退到 README。无需配图时可指向空文档。')
  }
  const images = new Set()
  for (const { image } of details) {
    if (image) images.add(image)
  }
  for (const image of images) checkImage(dir, image)
}

let packageCount = 0
try {
  const packages = readdirSync(PLUGINS, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && existsSync(join(PLUGINS, entry.name, 'package.json')))
    .map(entry => entry.name)
    .sort()
  packageCount = packages.length
  for (const dir of packages) {
    try {
      checkPackage(dir)
    } catch (error) {
      if (error instanceof DetailValidationError) {
        fail(dir, error.message)
      } else {
        console.error(`${dir}: 读不了——${error.message}`)
        process.exitCode = 2
      }
    }
  }
} catch (error) {
  console.error(`读不了 plugins/：${error.message}`)
  process.exitCode = 2
}

if (failures.length > 0) {
  for (const failure of failures) console.error(`✗ ${failure}`)
  console.error(`\n${String(failures.length)} 条不通过`)
  process.exitCode ??= 1
}
if (!process.exitCode) console.log(`✓ ${String(packageCount)} 个包的详情文档与配图`)
