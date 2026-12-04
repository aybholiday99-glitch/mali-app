import type { AuthUser, SupabaseConfig } from '../types/mali';
import { CENTRAL_SERVER_ONLY } from './centralStoragePolicy';
import { MAX_RECEIPT_BYTES, MAX_RECEIPTS, base64ByteLength } from '../utils/receiptCore';

export const MALI_RECEIPTS_BUCKET = 'mali-receipts';
export const MALI_RECEIPT_SCHEME = 'mali-receipt://';
export const SIGNED_RECEIPT_TTL_SECONDS = 300;

interface SignedUrlEntry {
  url: string;
  expiresAt: number;
}

const signedUrlCache = new Map<string, SignedUrlEntry>();

export function clearReceiptUrlCache(): void {
  signedUrlCache.clear();
}

export function isPrivateReceiptRef(value: string): boolean {
  return typeof value === 'string' && value.startsWith(MALI_RECEIPT_SCHEME);
}

/**
 * Extracts and validates a tenant-scoped object path inside the private
 * `mali-receipts` bucket, blocking path traversal and cross-user paths.
 */
export function extractReceiptObjectPath(value: string, expectedUserId?: string): string | null {
  if (!isPrivateReceiptRef(value)) return null;
  const rawPath = value.slice(MALI_RECEIPT_SCHEME.length).trim();
  if (!rawPath || rawPath.startsWith('/') || rawPath.includes('\\') || rawPath.includes('..') || rawPath.includes('?') || rawPath.includes('#')) {
    return null;
  }
  const segments = rawPath.split('/');
  if (segments.length < 2 || segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    return null;
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(rawPath)) return null;
  if (expectedUserId && segments[0] !== expectedUserId) return null;
  return rawPath;
}

/**
 * Validates receipt references and bounded inline JPEG/PNG/WebP data URLs,
 * rejecting arbitrary remote URLs, scripts, SVGs, HTML payloads, or path traversals.
 */
export function isSafeStoredReceiptValue(value: string, expectedUserId?: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_RECEIPT_BYTES * 2) return false;
  if (isPrivateReceiptRef(trimmed)) {
    return extractReceiptObjectPath(trimmed, expectedUserId) !== null;
  }
  const match = /^data:image\/(jpeg|png|webp);base64,([a-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) return false;
  const bytes = base64ByteLength(match[2]);
  return bytes !== null && bytes > 0 && bytes <= MAX_RECEIPT_BYTES;
}

function decodeBase64ToBytes(base64: string): Uint8Array | null {
  const bytes = base64ByteLength(base64);
  if (bytes === null || bytes < 4 || bytes > MAX_RECEIPT_BYTES) return null;
  let end = base64.length;
  while (end > 0 && base64[end - 1] === '=') {
    end -= 1;
  }
  const clean = base64.slice(0, end);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const output = new Uint8Array(bytes);
  let outIdx = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = alphabet.indexOf(clean[i]);
    const b = alphabet.indexOf(clean[i + 1]);
    const c = i + 2 < clean.length ? alphabet.indexOf(clean[i + 2]) : 0;
    const d = i + 3 < clean.length ? alphabet.indexOf(clean[i + 3]) : 0;
    if (a < 0 || b < 0 || c < 0 || d < 0) return null;
    output[outIdx++] = (a << 2) | (b >> 4);
    if (outIdx < bytes) output[outIdx++] = ((b & 15) << 4) | (c >> 2);
    if (outIdx < bytes) output[outIdx++] = ((c & 3) << 6) | d;
  }
  if (output[0] !== 255 || output[1] !== 216 || output[bytes - 2] !== 255 || output[bytes - 1] !== 217) {
    return null;
  }
  return output;
}

let receiptSequence = 0;
function randomReceiptObjectName(userId: string): string {
  const hex = (() => {
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const buf = new Uint8Array(12);
      globalThis.crypto.getRandomValues(buf);
      return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    receiptSequence += 1;
    return `${Date.now().toString(16)}-${receiptSequence.toString(16).padStart(8, '0')}`;
  })();
  return `${userId}/receipts/${Date.now()}-${hex}.jpg`;
}

export interface ReceiptStorageClient {
  storage?: {
    from(bucket: string): {
      upload(
        path: string,
        body: Uint8Array | Blob,
        options?: { contentType?: string; upsert?: boolean }
      ): Promise<{ data?: { path?: string } | null; error?: { message?: string } | null }>;
      createSignedUrl(
        path: string,
        expiresIn: number
      ): Promise<{ data?: { signedUrl?: string } | null; error?: { message?: string } | null }>;
      remove?(
        paths: string[]
      ): Promise<{ data?: unknown; error?: { message?: string } | null }>;
    };
  };
}

async function resolveStorageClient(
  config: Partial<SupabaseConfig> | undefined,
  override?: ReceiptStorageClient
): Promise<ReceiptStorageClient | null> {
  if (override) return override;
  const { getSharedSupabaseClient } = await import('./authService');
  return getSharedSupabaseClient(config) as unknown as ReceiptStorageClient;
}

export async function persistReceiptsToPrivateStorage(
  images: readonly string[],
  currentUser: AuthUser | null | undefined,
  config: Partial<SupabaseConfig> | undefined,
  clientOverride?: ReceiptStorageClient
): Promise<{ ok: boolean; images: string[]; message?: string }> {
  if (images.length > MAX_RECEIPTS) {
    return { ok: false, images: [], message: 'يمكن إرفاق 4 إيصالات كحد أقصى.' };
  }

  // Offline/test/guest sessions without a cloud user retain bounded inline JPEGs unless central-only is enforced.
  if (!currentUser || currentUser.isLocalOnly) {
    if (CENTRAL_SERVER_ONLY) {
      return { ok: false, images: [], message: 'يلزم تسجيل الدخول بحساب سحابي لحفظ الإيصالات في الوضع المركزي.' };
    }
    const valid = images.filter((img) => isSafeStoredReceiptValue(img));
    if (valid.length !== images.length) {
      return { ok: false, images: [], message: 'صيغة الإيصال غير صالحة أو تتجاوز الحد المسموح.' };
    }
    return { ok: true, images: valid };
  }

  const client = await resolveStorageClient(config, clientOverride);
  const bucketApi = client?.storage?.from?.(MALI_RECEIPTS_BUCKET);
  const persisted: string[] = [];

  for (const raw of images) {
    if (isPrivateReceiptRef(raw)) {
      const safePath = extractReceiptObjectPath(raw, currentUser.id);
      if (!safePath) {
        return { ok: false, images: [], message: 'مرجع الإيصال غير مصرح به لهذا الحساب.' };
      }
      persisted.push(raw);
      continue;
    }

    const match = /^data:image\/jpeg;base64,([a-z0-9+/=]+)$/i.exec(raw);
    if (!match) {
      return { ok: false, images: [], message: 'يُسمح فقط بإيصالات JPEG مضغوطة قبل الرفع.' };
    }
    const bytes = decodeBase64ToBytes(match[1]);
    if (!bytes) {
      return { ok: false, images: [], message: 'بيانات صورة الإيصال تالفة أو تتجاوز 200 كيلوبايت.' };
    }
    if (!bucketApi || typeof bucketApi.upload !== 'function') {
      return { ok: false, images: [], message: 'خدمة التخزين الخاص للإيصالات غير متاحة حالياً.' };
    }

    const objectPath = randomReceiptObjectName(currentUser.id);
    const { error } = await bucketApi.upload(objectPath, bytes, {
      contentType: 'image/jpeg',
      upsert: false,
    });
    if (error) {
      return {
        ok: false,
        images: [],
        message: 'تعذر رفع الإيصال إلى حاوية التخزين الخاصة. تحقق من الاتصال وصلاحيات الحاوية.',
      };
    }
    persisted.push(`${MALI_RECEIPT_SCHEME}${objectPath}`);
  }

  return { ok: true, images: persisted };
}

export async function resolveReceiptSignedUrl(
  rawUri: string,
  currentUser: AuthUser | null | undefined,
  config: Partial<SupabaseConfig> | undefined,
  clientOverride?: ReceiptStorageClient
): Promise<string | null> {
  if (!rawUri) return null;
  if (!isPrivateReceiptRef(rawUri)) {
    return isSafeStoredReceiptValue(rawUri) ? rawUri : null;
  }
  if (!currentUser || currentUser.isLocalOnly) return null;
  const objectPath = extractReceiptObjectPath(rawUri, currentUser.id);
  if (!objectPath) return null;

  const cacheKey = `${currentUser.id}:${objectPath}`;
  const cached = signedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 30_000) {
    return cached.url;
  }

  const client = await resolveStorageClient(config, clientOverride);
  const bucketApi = client?.storage?.from?.(MALI_RECEIPTS_BUCKET);
  if (!bucketApi || typeof bucketApi.createSignedUrl !== 'function') return null;

  const { data, error } = await bucketApi.createSignedUrl(objectPath, SIGNED_RECEIPT_TTL_SECONDS);
  if (error || !data?.signedUrl || !/^https?:\/\//i.test(data.signedUrl)) {
    return null;
  }
  signedUrlCache.set(cacheKey, {
    url: data.signedUrl,
    expiresAt: Date.now() + SIGNED_RECEIPT_TTL_SECONDS * 1000,
  });
  return data.signedUrl;
}

export function collectVaultReceiptRefs(state: {
  transactions?: { receiptImages?: string[] }[];
  deals?: { buyReceiptImages?: string[]; sales?: { receiptImages?: string[] }[] }[];
  debts?: { receiptImages?: string[]; installments?: { receiptImages?: string[] }[] }[];
  procedures?: { receiptImages?: string[] }[];
} | null | undefined): string[] {
  if (!state) return [];
  const refs = new Set<string>();
  const addAll = (list?: string[]) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (isPrivateReceiptRef(item)) refs.add(item);
    }
  };
  for (const tx of state.transactions || []) addAll(tx.receiptImages);
  for (const deal of state.deals || []) {
    addAll(deal.buyReceiptImages);
    for (const sale of deal.sales || []) addAll(sale.receiptImages);
  }
  for (const debt of state.debts || []) {
    addAll(debt.receiptImages);
    for (const inst of debt.installments || []) addAll(inst.receiptImages);
  }
  for (const proc of state.procedures || []) addAll(proc.receiptImages);
  return Array.from(refs);
}

export async function deletePrivateReceiptsFromStorage(
  uris: readonly string[],
  currentUser: AuthUser | null | undefined,
  config: Partial<SupabaseConfig> | undefined,
  clientOverride?: ReceiptStorageClient
): Promise<{ ok: boolean; deletedCount: number }> {
  if (!Array.isArray(uris) || uris.length === 0 || !currentUser || currentUser.isLocalOnly) {
    return { ok: true, deletedCount: 0 };
  }
  const paths = Array.from(
    new Set(
      uris
        .map((uri) => extractReceiptObjectPath(uri, currentUser.id))
        .filter((path): path is string => Boolean(path))
    )
  );
  if (paths.length === 0) {
    return { ok: true, deletedCount: 0 };
  }
  for (const path of paths) {
    signedUrlCache.delete(`${currentUser.id}:${path}`);
  }
  const client = await resolveStorageClient(config, clientOverride);
  const bucketApi = client?.storage?.from?.(MALI_RECEIPTS_BUCKET);
  if (!bucketApi || typeof bucketApi.remove !== 'function') {
    return { ok: false, deletedCount: 0 };
  }
  try {
    const { error } = await bucketApi.remove(paths);
    if (error) return { ok: false, deletedCount: 0 };
    return { ok: true, deletedCount: paths.length };
  } catch {
    return { ok: false, deletedCount: 0 };
  }
}
