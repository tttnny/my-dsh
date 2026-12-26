import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, posix, sep } from 'node:path';
import { readJson } from './repo.mjs';

export class DetailValidationError extends Error {}

function packageFile(root, path, source) {
  if (typeof path !== 'string' || !path.trim() || isAbsolute(path) || /^[a-z][a-z\d+.-]*:/i.test(path)
      || path.includes('\\') || path.includes('\0') || path.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new DetailValidationError(`${source} 指向的 ${JSON.stringify(path)} 不是包内相对路径`);
  }
  const file = join(root, path);
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new DetailValidationError(`${source} 指向的 ${path} 不存在或不是文件`);
  }
  if (!realpathSync(file).startsWith(root + sep)) throw new DetailValidationError(`${source} 指向包外文件 ${path}`);
  return file;
}

export function* pluginDetails(dir) {
  const root = realpathSync(dir);
  const localeDir = join(root, 'locale');
  if (!statSync(localeDir, { throwIfNoEntry: false })) return;
  for (const name of readdirSync(localeDir).sort()) {
    if (!name.endsWith('.json')) continue;
    const locale = `locale/${name}`;
    let detail;
    try {
      detail = readJson(packageFile(root, locale, locale))?.meta?.detail;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new DetailValidationError(`${locale} 的 JSON 无效：${error.message}`);
    }
    if (detail === undefined || (typeof detail === 'string' && detail.trim() === '')) {
      yield { locale };
      continue;
    }
    const documentFile = packageFile(root, detail, `${locale} 的 meta.detail`);
    if (!/\.(?:md|markdown)$/i.test(detail)) throw new DetailValidationError(`${detail} 应以 .md 或 .markdown 结尾`);
    const markdown = readFileSync(documentFile, 'utf8').trim();
    if (!markdown) {
      throw new DetailValidationError(`${detail} 是空文档：宿主会因声明了 meta.detail 而停止回退 README，导致详情页空白。请从 ${locale} 删掉 meta.detail（回退 README），或填入一行带替代文字的配图引用`);
    }
    const match = /^!\[([^\]\r\n]+)\]\(([^)\s]+)(?: "[^"\r\n]*")?\)$/u.exec(markdown);
    if (!match || !match[1].trim()) {
      throw new DetailValidationError(`${detail} 只放一行带替代文字的预览图引用（不在 detail 重复维护 README 正文；不配预览图请从所有 locale 删掉 meta.detail 回退 README）`);
    }
    const target = match[2];
    if (isAbsolute(target) || /^[a-z][a-z\d+.-]*:/i.test(target)) {
      throw new DetailValidationError(`${detail} 应使用配图的相对路径：${target}`);
    }
    const image = posix.join(posix.dirname(detail), target);
    packageFile(root, image, detail);
    yield { locale, detail, image };
  }
}
