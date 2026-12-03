import { NextRequest, NextResponse } from "next/server";
import { createAuthenticatedSupabaseClient } from "@/lib/supabase/server";

const checkoutErrors: Record<string, { status: number; message: string }> = {
  checkout_address_invalid: {
    status: 400,
    message: "Alamat pengiriman belum dipilih atau tidak valid.",
  },
  checkout_cart_empty: {
    status: 400,
    message: "Keranjang kamu masih kosong.",
  },
  checkout_product_unavailable: {
    status: 409,
    message: "Produk sudah tidak tersedia.",
  },
  checkout_stock_insufficient: {
    status: 409,
    message: "Stok varian produk tidak mencukupi.",
  },
  checkout_quantity_invalid: {
    status: 400,
    message: "Jumlah produk tidak valid.",
  },
  checkout_dp_not_eligible: {
    status: 409,
    message:
      "Metode Down Payment (DP) hanya tersedia jika semua item adalah produk Pre-Order yang memiliki harga DP.",
  },
  checkout_payment_scheme_invalid: {
    status: 400,
    message: "Metode pembayaran tidak valid.",
  },
};

function getPaymentScheme(value: unknown): "full" | "dp" {
  if (
    typeof value === "object" &&
    value !== null &&
    "paymentScheme" in value &&
    value.paymentScheme === "dp"
  ) {
    return "dp";
  }
  return "full";
}

function getAddressId(value: unknown) {
  if (typeof value !== "object" || value === null || !("addressId" in value)) {
    return null;
  }

  const addressId = value.addressId;
  return typeof addressId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      addressId,
    )
    ? addressId
    : null;
}

export async function POST(request: NextRequest) {
  const accessToken = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return NextResponse.json(
      { error: "Silakan masuk untuk melanjutkan checkout." },
      { status: 401 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Alamat pengiriman belum dipilih." },
      { status: 400 },
    );
  }

  const addressId = getAddressId(payload);
  if (!addressId) {
    return NextResponse.json(
      { error: "Alamat pengiriman belum dipilih." },
      { status: 400 },
    );
  }

  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (
    !idempotencyKey ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    )
  ) {
    return NextResponse.json(
      { error: "Checkout request expired. Silakan coba lagi." },
      { status: 400 },
    );
  }

  let supabase;
  try {
    supabase = createAuthenticatedSupabaseClient(accessToken);
  } catch {
    return NextResponse.json(
      { error: "Checkout gagal dimuat. Silakan coba lagi." },
      { status: 503 },
    );
  }

  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser(accessToken);
    if (authError || !user) {
      return NextResponse.json(
        { error: "Silakan masuk untuk melanjutkan checkout." },
        { status: 401 },
      );
    }

    const paymentScheme = getPaymentScheme(payload);
    const { data: orderId, error: checkoutError } = await supabase.rpc(
      "checkout_catalog_variant_idempotent",
      {
        p_address_id: addressId,
        p_idempotency_key: idempotencyKey,
        p_payment_scheme: paymentScheme,
      },
    );
    if (checkoutError) {
      if (process.env.NODE_ENV === "development") {
        console.error("[Checkout] Order creation failed", {
          code: checkoutError.code,
          message: checkoutError.message,
        });
      }

      const knownError = checkoutErrors[checkoutError.message];
      return NextResponse.json(
        {
          error:
            knownError?.message ??
            "Terjadi kesalahan saat membuat pesanan. Silakan coba lagi.",
        },
        { status: knownError?.status ?? 500 },
      );
    }

    return NextResponse.json({ orderId }, { status: 201 });
  } catch (error) {
    if (process.env.NODE_ENV === "development") {
      console.error("[Checkout] Unexpected order creation failure", error);
    }
    return NextResponse.json(
      { error: "Terjadi kesalahan saat membuat pesanan. Silakan coba lagi." },
      { status: 500 },
    );
  }
}
