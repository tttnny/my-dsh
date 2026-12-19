import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import type { ContentBlock, ImageBlock } from '@deepseek-ai/dsh-llm';

let sharpModule: Promise<typeof import('sharp')> | undefined;
const loadSharp = () => sharpModule ??= import('sharp');

function layout(run: ImageBlock[], edge: number, pixels: number) {
  const { width, height } = run[0].attachment;
  for (let count = run.length; count >= 2; count--) {
    const fits = [];
    for (let cols = 1; cols <= count; cols++) {
      const rows = Math.ceil(count / cols);
      const w = cols * width + (cols - 1) * 4;
      const h = rows * height + (rows - 1) * 4;
      if (w <= edge && h <= edge && w * h <= pixels && cols * rows === count) {
        fits.push({ count, cols, w, h });
      }
    }
    if (fits.length) return fits.sort((a, b) => Math.max(a.w, a.h) - Math.max(b.w, b.h) || a.w * a.h - b.w * b.h)[0];
  }
}

export async function groupScreenshots(
  blocks: readonly ContentBlock[], store: AttachmentStore | undefined, seq: number, signal: AbortSignal,
  warn: (error: unknown) => void,
): Promise<ContentBlock[] | undefined> {
  const out: ContentBlock[] = [];
  let changed = false;
  for (let i = 0; i < blocks.length;) {
    const first = blocks[i];
    if (signal.aborted) return;
    if (first.type !== 'image' || first.offloaded || !store) { out.push(first); i++; continue; }
    const { width, height } = first.attachment;
    const run: ImageBlock[] = [];
    for (let j = i; j < blocks.length && run.length < 6; j++) {
      const b = blocks[j];
      if (b.type !== 'image' || b.offloaded || b.attachment.width !== width || b.attachment.height !== height) break;
      run.push(b);
    }
    if (run.length < 2 || width < 1 || height < 1) { out.push(first); i++; continue; }
    try {
      const { maxImageDimension, maxImagePixels } = store.imageLimits;
      const plan = layout(run, Math.min(2048, maxImageDimension), Math.min(2048 ** 2, maxImagePixels));
      if (!plan) { out.push(first); i++; continue; }
      const { count, cols, w, h } = plan;
      const [{ default: sharp }, loaded] = await Promise.all([
        loadSharp(),
        Promise.all(run.slice(0, count).map(item => store.readImage(item.attachment, signal))),
      ]);
      if (signal.aborted) return;
      const layers = loaded.map(({ data }, j) => ({
        input: Buffer.from(data),
        left: (j % cols) * (width + 4),
        top: Math.floor(j / cols) * (height + 4),
      }));
      const data = await sharp({ create: { width: w, height: h, channels: 4, background: '#808080' } })
        .composite(layers).png().toBuffer();
      if (signal.aborted) return;
      const sheet = await store.saveImage({ data, mediaType: 'image/png', name: `screens-${seq}-${i}.png` });
      if (sheet.width !== w || sheet.height !== h) throw new Error('Attachment store resized the screenshot sheet');
      out.push({ type: 'text', text: `[${count} screenshots in reading order, ${cols} column(s). Older images may be omitted on replay. Record visible evidence before the next batch. Originals: session_event_read({seq: ${seq}}), blocks ${i}–${i + count - 1}.]` },
        { type: 'image', attachment: sheet });
      i += count;
      changed = true;
    } catch (error) {
      if (signal.aborted) return;
      warn(error);
      return;
    }
  }
  return changed ? out : undefined;
}
