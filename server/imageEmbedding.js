import sharp from 'sharp';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let extractor = null;
let initPromise = null;
let initFailed = false;

export async function initEmbeddingModel() {
  if (initFailed) return false;
  if (extractor) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      // Dynamic import to avoid top-level await issues
      const { pipeline, RawImage, env } = await import('@huggingface/transformers');
      env.cacheDir = path.join(__dirname, '..', '.model_cache');
      env.allowLocalModels = false;

      console.log('[CLIP] جاري تحميل نموذج البحث الذكي بالصورة...');
      const pipe = await pipeline('image-feature-extraction', 'Xenova/clip-vit-base-patch32', {
        quantized: true,
      });
      extractor = { pipe, RawImage };
      console.log('[CLIP] تم تحميل نموذج CLIP بنجاح ✓');
      return true;
    } catch (err) {
      console.error('[CLIP] فشل تحميل النموذج، سيتم الاستعانة بـ dHash:', err.message);
      initFailed = true;
      return false;
    }
  })();

  return initPromise;
}

export async function getEmbedding(imageBuffer) {
  const ready = await initEmbeddingModel();
  if (!ready || !extractor) return null;

  try {
    const { data, info } = await sharp(imageBuffer)
      .resize(224, 224, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { RawImage, pipe } = extractor;
    const image = new RawImage(new Uint8ClampedArray(data), info.width, info.height, info.channels);
    const output = await pipe(image, { pooling: 'mean', normalize: true });
    return Array.from(output.data);
  } catch (err) {
    console.error('[CLIP] خطأ في استخراج الميزات:', err.message);
    return null;
  }
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}
