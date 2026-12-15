import { ApiError } from '../api/errors';
import type { UploadPurpose } from '../api/backend';
import type { Attachment, PremiumTier } from '../types';
import { newId } from './id';
import { compressImage, readAsDataUrl } from './image';
import { limitsFor } from './premium';

/**
 * Turn a file into an inline data-URL attachment, shrinking images so they fit in a
 * database document. Used by the mock backend and by Firebase when Storage is off.
 */
export async function inlineUpload(
  file: File | Blob,
  purpose: UploadPurpose,
  tier: PremiumTier,
  { maxRawBytes = 700 * 1024, maxGifBytes = 1.2 * (1 << 20) }: { maxRawBytes?: number; maxGifBytes?: number } = {},
): Promise<Attachment> {
  const name = file instanceof File ? file.name : `${purpose}.bin`;
  const lim = limitsFor(tier);
  if (file.size > lim.maxUploadBytes) throw new ApiError(`Files can be up to ${Math.round(lim.maxUploadBytes / (1 << 20))} MB on your plan`);

  if (file.type.startsWith('image/')) {
    const isGif = file.type === 'image/gif';
    if (isGif && purpose === 'avatar' && !lim.animatedAvatar) {
      // Non-subscribers get a still frame instead of an animated avatar.
    } else if (isGif && file.size < maxGifBytes && (purpose === 'attachment' || purpose === 'avatar')) {
      return { id: newId(), url: await readAsDataUrl(file), name, size: file.size, contentType: file.type };
    }
    const box = purpose === 'banner' ? [960, 384] : purpose === 'attachment' ? [1280, 1280] : [256, 256];
    const { dataUrl, width, height } = await compressImage(file, box[0], box[1], purpose === 'attachment' ? 0.8 : 0.78);
    return { id: newId(), url: dataUrl, name, size: Math.round(dataUrl.length * 0.75), contentType: 'image/webp', width, height };
  }
  if (file.size > maxRawBytes) {
    throw new ApiError(
      `Without file storage turned on, non-image files can be up to ${Math.round(maxRawBytes / 1024)} KB. Images of any size are shrunk automatically.`,
    );
  }
  return { id: newId(), url: await readAsDataUrl(file), name, size: file.size, contentType: file.type || 'application/octet-stream' };
}

