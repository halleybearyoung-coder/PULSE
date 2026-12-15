/** Read a file as a data URL. */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = src;
  });
}

/**
 * Downscale an image so it fits in maxW×maxH and re-encode it. Used by the mock backend so
 * images fit in localStorage; a real server would store the original in object storage.
 */
export async function compressImage(
  file: Blob,
  maxW: number,
  maxH = maxW,
  quality = 0.82,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const src = await readAsDataUrl(file);
  const img = await loadImage(src);
  const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/webp', quality);
  return { dataUrl, width, height };
}

export async function imageSize(src: string): Promise<{ width: number; height: number }> {
  const img = await loadImage(src);
  return { width: img.naturalWidth, height: img.naturalHeight };
}
