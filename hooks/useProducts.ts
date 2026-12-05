"use client";

import { useEffect, useState } from "react";
import type { Product } from "@/components/ProductCard";
import { resolveStorageImageUrl } from "@/lib/storage-image";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { ProductStatus } from "@/lib/supabase/database";

export function useProducts(status?: ProductStatus) {
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadProducts() {
      if (!isSupabaseConfigured) {
        setLoadError(true);
        setIsLoading(false);
        return;
      }

      try {
        const supabase = createClient();
        const productsQuery = supabase
          .from("products")
          .select(
            "id, title, slug, description, category, price, stock, image_url, is_catalog, po_status, status, is_featured, created_at, updated_at",
          )
          .eq("is_catalog", true)
          .order("created_at", { ascending: false });
        const { data, error } = status
          ? await productsQuery.eq("status", status)
          : await productsQuery;
        if (error) {
          if (process.env.NODE_ENV === "development") {
            console.error("[Catalog] Supabase products query failed", {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            });
          }
          throw error;
        }
        const loadedProducts = data ?? [];
        let mappedProducts: Product[] = loadedProducts;

        if (loadedProducts.length > 0) {
          const productIds = loadedProducts.map((product) => product.id);
          const [imagesResult, variantsResult] = await Promise.all([
            supabase
              .from("product_images")
              .select("product_id, image_url, is_primary, sort_order")
              .in("product_id", productIds)
              .order("sort_order", { ascending: true }),
            supabase
              .from("product_variants")
              .select("product_id, price, dp_price, image_url")
              .in("product_id", productIds)
              .eq("status", "active"),
          ]);

          const imagesByProduct = new Map<
            string,
            NonNullable<typeof imagesResult.data>
          >();
          if (imagesResult.error) {
            if (process.env.NODE_ENV === "development") {
              console.error("[Catalog] Product gallery query failed", {
                code: imagesResult.error.code,
                message: imagesResult.error.message,
              });
            }
          } else {
            for (const image of imagesResult.data ?? []) {
              const images = imagesByProduct.get(image.product_id) ?? [];
              images.push(image);
              imagesByProduct.set(image.product_id, images);
            }
          }

          const minDpByProduct = new Map<string, number>();
          const variantImageByProduct = new Map<string, string>();
          if (!variantsResult.error) {
            for (const variant of variantsResult.data ?? []) {
              if (
                variant.dp_price !== null &&
                variant.dp_price > 0 &&
                variant.dp_price < variant.price
              ) {
                const current = minDpByProduct.get(variant.product_id);
                if (current === undefined || variant.dp_price < current) {
                  minDpByProduct.set(variant.product_id, variant.dp_price);
                }
              }
              if (
                variant.image_url &&
                !variantImageByProduct.has(variant.product_id)
              ) {
                variantImageByProduct.set(
                  variant.product_id,
                  variant.image_url,
                );
              }
            }
          }

          mappedProducts = loadedProducts.map((product) => {
            const images = imagesByProduct.get(product.id) ?? [];
            const primaryImage =
              images.find((image) => image.is_primary) ?? images[0];
            const minDpPrice =
              product.po_status === "preorder"
                ? (minDpByProduct.get(product.id) ?? null)
                : null;
            const resolvedImageUrl =
              resolveStorageImageUrl(
                primaryImage?.image_url,
                "product-images",
              ) ??
              resolveStorageImageUrl(product.image_url, "product-images") ??
              resolveStorageImageUrl(
                variantImageByProduct.get(product.id),
                "product-images",
              );
            return {
              ...product,
              image_url: resolvedImageUrl,
              min_dp_price: minDpPrice,
            };
          });
        }

        if (isMounted) setProducts(mappedProducts);
      } catch {
        if (isMounted) setLoadError(true);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadProducts();
    return () => {
      isMounted = false;
    };
  }, [status]);

  return { products, isLoading, loadError };
}
