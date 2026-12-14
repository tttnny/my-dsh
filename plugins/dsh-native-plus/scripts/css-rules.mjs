

export function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function splitTopLevel(text) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = '';
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (quote !== '') {
      if (ch === '\\') index += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }
  const last = text.slice(start).trim();
  if (last !== '') parts.push(last);
  return parts;
}

function topLevelDeclarations(body) {
  let out = '';
  let index = 0;
  while (index < body.length) {
    if (body[index] === '{') {
      const boundary = Math.max(out.lastIndexOf(';'), out.lastIndexOf('}'));
      out = out.slice(0, boundary + 1);
      let depth = 1;
      let cursor = index + 1;
      while (cursor < body.length && depth > 0) {
        if (body[cursor] === '{') depth += 1;
        else if (body[cursor] === '}') depth -= 1;
        cursor += 1;
      }
      index = cursor;
      continue;
    }
    out += body[index];
    index += 1;
  }
  return out;
}

function parseRange(text, parents, atRules, rules) {
  let index = 0;
  while (index < text.length) {
    while (index < text.length && /[\s;]/.test(text[index])) index += 1;
    if (index >= text.length) break;
    const open = text.indexOf('{', index);
    if (open === -1) break;
    const segment = text.slice(index, open);
    const prelude = segment.slice(segment.lastIndexOf(';') + 1).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < text.length && depth > 0) {
      if (text[cursor] === '{') depth += 1;
      else if (text[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) throw new Error('Unbalanced CSS block: ' + prelude.slice(0, 60));
    const body = text.slice(open + 1, cursor - 1);
    if (prelude.startsWith('@')) {
      if (!/^@(?:keyframes|font-face|page)\b/.test(prelude)) {
        parseRange(body, parents, [...atRules, prelude], rules);
      }
    } else {
      const expanded = [];
      for (const raw of splitTopLevel(prelude)) {
        const child = raw.trim();
        if (child === '') continue;
        if (parents.length === 0) expanded.push(child);
        else {
          for (const parent of parents) {
            expanded.push(child.includes('&') ? child.replaceAll('&', parent) : parent + ' ' + child);
          }
        }
      }
      const declarations = topLevelDeclarations(body).trim();
      if (declarations !== '') {
        for (const selector of expanded) rules.push({ selector, body: declarations, atRules: [...atRules] });
      }
      parseRange(body, expanded, atRules, rules);
    }
    index = cursor;
  }
}

export function flattenRules(css) {
  const rules = [];
  parseRange(stripComments(css), [], [], rules);
  return rules;
}
