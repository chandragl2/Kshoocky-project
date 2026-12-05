export type PublicStorageBucket =
  | "product-images"
  | "preorder-images"
  | "featured-events";

const KNOWN_BUCKETS: readonly PublicStorageBucket[] = [
  "product-images",
  "preorder-images",
  "featured-events",
];

function encodeStoragePath(path: string) {
  return path
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

/**
 * Resolves a product or event image value to a public URL.
 * - Full http(s) URLs and root-relative paths are returned untouched so existing
 *   bucket URLs (e.g. `product-images`, `featured-events`, `preorder-images`)
 *   are never overwritten.
 * - Relative storage object paths are expanded against the matching bucket or
 *   `defaultBucket`.
 */
export function resolveStorageImageUrl(
  rawUrl: string | null | undefined,
  defaultBucket: PublicStorageBucket = "product-images",
): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("/")) {
    return trimmed;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(
    /\/+$/,
    "",
  );
  if (!supabaseUrl) return trimmed;

  const cleaned = trimmed.replace(/^\/+/, "");
  const matchedBucket = KNOWN_BUCKETS.find((bucket) =>
    cleaned.startsWith(`${bucket}/`),
  );
  const bucket = matchedBucket ?? defaultBucket;
  const objectPath = matchedBucket
    ? cleaned.slice(matchedBucket.length + 1)
    : cleaned;

  if (!objectPath) return null;
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${encodeStoragePath(objectPath)}`;
}
