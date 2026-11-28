const prefix = 'plugins/??';
const entrySuffix = '/client.js';

/** Map each exact client entry to its shortest bundle URL in the server-rendered page. */
export function clientBundleUrls(html) {
  const addresses = [...new Set([...html.matchAll(/plugins\/\?\?[^"'\s]+/g)]
    .map(([address]) => address.replaceAll('&amp;', '&')))];
  addresses.sort((a, b) => a.length - b.length);

  const byPackage = new Map();
  for (const address of addresses) {
    const [entries] = address.slice(prefix.length).split('&', 1);
    for (const entry of entries.split(',')) {
      const path = entry.replace(/%2f/gi, '/');
      if (!path.endsWith(entrySuffix)) continue;
      const name = path.slice(0, -entrySuffix.length);
      if (!byPackage.has(name)) byPackage.set(name, address);
    }
  }
  return byPackage;
}

/** JavaScript bundles can spell localized text with Unicode escapes. */
export function countBundleMarker(source, marker) {
  const literalHits = source.split(marker).length - 1;
  if (literalHits > 0) return literalHits;

  const decoded = source.replace(/\\\\|\\(?:u(?:\{([0-9a-f]{1,6})\}|([0-9a-f]{4}))|x([0-9a-f]{2}))/gi, (escape, codePoint, utf16, byte) => {
    const value = Number.parseInt(codePoint ?? utf16 ?? byte, 16);
    return value <= 0x10ffff ? String.fromCodePoint(value) : escape;
  });
  return decoded.split(marker).length - 1;
}
