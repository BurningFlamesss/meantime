import { AD_LOGO } from "@meantime/shared/constants";
import { sniffLogoDataUrl } from "@meantime/shared";

/** Source files larger than this are refused before decoding. */
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable"));
    };
    img.src = url;
  });
}

/**
 * Re-encodes any uploaded image as a small square raster within the
 * `AD_LOGO` limits, used for ad logos and profile pictures alike. Drawing to a
 * canvas strips metadata and any embedded script (SVG is rejected outright),
 * and the result is checked with the same byte sniffer the API uses.
 * `noun` only shapes the error messages ("logo", "photo").
 */
export async function encodeSquareImage(file: File, noun: string): Promise<string> {
  if (file.type === "image/svg+xml") throw new Error(`SVG ${noun}s are not accepted. Use PNG, JPEG, or WebP.`);
  if (!file.type.startsWith("image/")) throw new Error("Choose a PNG, JPEG, or WebP image.");
  if (file.size > MAX_SOURCE_BYTES) throw new Error("That image is over 5 MB. Choose a smaller file.");
  const img = await loadImage(file).catch(() => {
    throw new Error("That image could not be read.");
  });
  const size = AD_LOGO.SIZE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not process the image.");
  // Cover-crop: fill the square, centred, without stretching.
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = (img.naturalWidth - side) / 2;
  const sy = (img.naturalHeight - side) / 2;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  const attempts: Array<[string, number | undefined]> = [
    ["image/webp", 0.86],
    ["image/webp", 0.7],
    ["image/webp", 0.5],
    ["image/png", undefined],
    ["image/jpeg", 0.8],
    ["image/jpeg", 0.6],
  ];
  for (const [type, quality] of attempts) {
    const data = canvas.toDataURL(type, quality);
    // Browsers without a WebP encoder silently return PNG; the sniffer
    // checks the real bytes either way.
    if (sniffLogoDataUrl(data)) return data;
  }
  throw new Error(`That ${noun} is too detailed to fit in 24 KB. Try a simpler image.`);
}
