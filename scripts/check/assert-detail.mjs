#!/usr/bin/env node
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DetailValidationError, pluginDetails } from '../../tools/lib/plugin-details.mjs'

const ROOT = resolve(import.meta.dirname, '../..')
const DEFAULT_MAX_IMAGE_BYTES = 5 * 1024 * 1024
const EMBEDDED_BRAND_IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+=*$/i
const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const FORBIDDEN_ELEMENTS = new Set(['text', 'foreignObject', 'script', 'style', 'animate', 'animateTransform', 'animateMotion', 'set'])

export function createDetailChecker(root = ROOT) {
  const failures = []
  const warnings = []
  const ioErrors = []
  const fail = (pkg, message) => {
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
      elements.push({ name, attributes, depth: ancestors.length })
      if (!selfClosing) ancestors.push(name)
    }
    if (end !== markup.length || ancestors.length || !elements.length) throw new DetailValidationError('SVG 文档格式无效')
    return elements
  }

  function validateSvg(pkg, label, svg) {
    if (Buffer.byteLength(svg) > DEFAULT_MAX_IMAGE_BYTES) {
      warnings.push(`${label} 超过 DSH 默认的单图 5 MiB 上限，请核对目标实例的配图上限`)
    }
    let elements
    try {
      elements = svgElements(svg)
    } catch (error) {
      if (!(error instanceof DetailValidationError)) throw error
      fail(pkg, `${label}: ${error.message}`)
      return
    }
    const { name: rootElement, attributes: canvas } = elements[0]
    const namespace = rootElement.includes(':') ? `xmlns:${rootElement.split(':')[0]}` : 'xmlns'
    if (rootElement.split(':').at(-1) !== 'svg' || canvas.get(namespace) !== SVG_NAMESPACE) {
      fail(pkg, `${label} 的根元素应为 SVG`)
      return
    }
    if (canvas.get('width') !== '640' || canvas.get('height') !== '360'
        || !/^0\s+0\s+640\s+360$/.test(canvas.get('viewBox')?.trim() ?? '')) {
      fail(pkg, `${label} 不是 640×360 SVG 画布（仓库视觉规范，非宿主硬限制：宿主支持 PNG/JPEG/WebP/AVIF/SVG 等格式）`)
    }
    const first = elements.find(({ name, depth }) => depth === 1 && !['defs', 'title', 'desc', 'metadata'].includes(name.split(':').at(-1)))
    const bg = first?.attributes
    if (first?.name.split(':').at(-1) !== 'rect' || bg.get('fill')?.toUpperCase() !== '#F2F5FA'
        || bg.get('width') !== '640' || bg.get('height') !== '360'
        || ['x', 'y', 'rx', 'ry'].some(key => Number(bg.get(key) ?? 0) !== 0)
        || ['transform', 'style', 'mask', 'clip-path', 'filter', 'display', 'visibility'].some(key => bg.has(key))
        || ['opacity', 'fill-opacity'].some(key => Number(bg.get(key) ?? 1) !== 1)) {
      fail(pkg, `${label} 首个绘制元素应为覆盖 640×360 画布的 #F2F5FA 浅蓝底矩形（仓库视觉规范，非宿主硬限制）`)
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

  function checkImage(pkg, image) {
    const path = join(root, 'plugins', pkg, image)
    const label = relative(root, path)
    if (!/\.svg$/i.test(image)) throw new DetailValidationError(`${label} 应为 SVG 文件（仓库视觉规范，非宿主硬限制：宿主支持 PNG/JPEG/WebP/AVIF/SVG 等格式）`)
    validateSvg(pkg, label, readFileSync(path, 'utf8'))
  }

  function checkPackage(dir) {
    const details = [...pluginDetails(join(root, 'plugins', dir))]
    const declared = details.some(({ detail }) => Boolean(detail))
    if (!declared && existsSync(join(root, 'plugins', dir, 'docs'))) {
      fail(dir, '所有 locale 均未声明 meta.detail（由宿主在「概述」回退加载 README），但包内仍留有 docs/ 目录：不配预览图请删掉 docs/；要配图请在 locale 声明 meta.detail 指向只含一行图片引用的文档。')
    }
    const images = new Set()
    for (const { image } of details) {
      if (image) images.add(image)
    }
    for (const image of images) checkImage(dir, image)
  }

  function checkAll() {
    const plugins = join(root, 'plugins')
    const packages = readdirSync(plugins, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && existsSync(join(plugins, entry.name, 'package.json')))
      .map(entry => entry.name)
      .sort()
    for (const dir of packages) {
      try {
        checkPackage(dir)
      } catch (error) {
        if (error instanceof DetailValidationError) {
          fail(dir, error.message)
        } else {
          ioErrors.push(`${dir}: 读不了——${error.message}`)
        }
      }
    }
    return packages.length
  }

  return { failures, warnings, ioErrors, validateSvg, checkAll }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const stdin = process.argv[2] === '--stdin'
  const checker = createDetailChecker()
  let packageCount
  try {
    if (stdin) checker.validateSvg('详情图', process.argv[3], readFileSync(0, 'utf8'))
    else packageCount = checker.checkAll()
  } catch (error) {
    console.error(`读取详情图失败：${error.message}`)
    process.exitCode = 2
  }
  for (const warning of checker.warnings) console.warn(`! ${warning}`)
  for (const error of checker.ioErrors) console.error(error)
  if (checker.ioErrors.length > 0) process.exitCode = 2
  if (checker.failures.length > 0) {
    for (const failure of checker.failures) console.error(`✗ ${failure}`)
    console.error(`\n${String(checker.failures.length)} 条不通过`)
    process.exitCode ??= 1
  }
  if (!stdin && !process.exitCode) console.log(`✓ ${String(packageCount)} 个包的详情文档与配图`)
}
