import { VISUAL_DESKTOP_WIDTH, VISUAL_PHONE_WIDTH } from "@brainarena/shared-types";
import sharp from "sharp";

export interface RenderedWebp {
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
}

export async function renderWebp(source: Buffer, targetWidth: number): Promise<RenderedWebp> {
  const rendered = await sharp(source, { failOn: "error" })
    .rotate()
    .resize({ width: targetWidth, withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  return { bytes: rendered.data, width: rendered.info.width, height: rendered.info.height };
}

export async function renderPublishedVariants(
  source: Buffer,
): Promise<{ readonly phone: RenderedWebp; readonly desktop: RenderedWebp }> {
  const [phone, desktop] = await Promise.all([
    renderWebp(source, VISUAL_PHONE_WIDTH),
    renderWebp(source, VISUAL_DESKTOP_WIDTH),
  ]);
  return { phone, desktop };
}
