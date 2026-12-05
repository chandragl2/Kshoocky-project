"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Circle,
  CircleDot,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  PackageOpen,
  Truck,
} from "lucide-react";
import { formatCurrency } from "@/lib/format-currency";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { Database, Json } from "@/lib/supabase/database";
import {
  ORDER_STATUS_LABELS,
  ORDER_TIMELINE_STEPS,
  orderTimelineProgress,
} from "@/lib/order-status";
import {
  buildCourierTrackingUrl,
  shipmentStatusLabel,
} from "@/lib/shipment-status";
import { getDokuPaymentUrlFromResponse } from "@/lib/doku/payment-url";
import {
  parseDokuPaymentDetails,
  resolveDisplayedPaymentStatus,
  type PaymentDetails,
} from "@/lib/doku/payment-view";

type Order = Database["public"]["Tables"]["orders"]["Row"];
type Shipment = Pick<
  Database["public"]["Tables"]["shipments"]["Row"],
  "id" | "shipping_courier" | "tracking_number" | "current_status" | "updated_at"
>;
type ShipmentLog = Pick<
  Database["public"]["Tables"]["shipment_logs"]["Row"],
  "id" | "status_title" | "location" | "description" | "created_at"
>;
type OrderItem = Pick<
  Database["public"]["Tables"]["order_items"]["Row"],
  | "id"
  | "product_title"
  | "quantity"
  | "unit_price"
  | "subtotal"
  | "variant_sku_snapshot"
  | "variant_label_snapshot"
  | "variant_options_snapshot"
> & {
  products?: Pick<
    Database["public"]["Tables"]["products"]["Row"],
    "po_status"
  > | null;
};
type ShippingAddress = {
  label?: string;
  recipient_name?: string;
  phone_number?: string;
  address_line?: string;
  city?: string;
  province?: string;
  postal_code?: string;
};

const paymentLabels: Record<string, string> = {
  pending: "Menunggu Pembayaran",
  partially_paid: "DP Lunas (Menunggu Pelunasan)",
  paid: "Pembayaran Berhasil",
  failed: "Pembayaran Gagal",
  refunded: "Dana Dikembalikan",
  expired: "Pembayaran Kedaluwarsa",
};

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: Json | undefined) {
  return typeof value === "string" ? value : "";
}

function parseShippingAddress(value: Json): ShippingAddress | null {
  if (!isRecord(value)) return null;
  return {
    label: stringValue(value.label),
    recipient_name: stringValue(value.recipient_name),
    phone_number: stringValue(value.phone_number),
    address_line: stringValue(value.address_line),
    city: stringValue(value.city),
    province: stringValue(value.province),
    postal_code: stringValue(value.postal_code),
  };
}

const DEFAULT_ADMIN_WHATSAPP = "6282161756566";

function buildAdminWhatsAppUrl(orderNumber: string) {
  const rawPhone =
    process.env.NEXT_PUBLIC_ADMIN_WHATSAPP?.trim() || DEFAULT_ADMIN_WHATSAPP;
  const normalizedPhone =
    rawPhone.replace(/[^\d]/g, "") || DEFAULT_ADMIN_WHATSAPP;
  const message = `Halo Admin Kshoocky, saya ingin bertanya mengenai pesanan saya dengan nomor order ${orderNumber}.`;
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function OrderResultPage() {
  const params = useParams<{ orderId: string }>();
  const router = useRouter();
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [shipmentLogs, setShipmentLogs] = useState<ShipmentLog[]>([]);
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetails | null>(
    null,
  );
  const [paymentError, setPaymentError] = useState("");
  const [isStartingPayment, setIsStartingPayment] = useState(false);
  const startingPaymentRef = useRef(false);
  const [copiedTracking, setCopiedTracking] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyTracking(trackingNumber: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(trackingNumber);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = trackingNumber;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedTracking(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedTracking(false);
      }, 2000);
    } catch {
      setCopiedTracking(false);
    }
  }

  useEffect(() => {
    let isMounted = true;

    async function loadOrder() {
      if (!isSupabaseConfigured) {
        setLoadError(true);
        setIsLoading(false);
        return;
      }

      try {
        const supabase = createClient();
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError || !user) {
          router.replace("/login");
          return;
        }

        const { data: orderData, error: orderError } = await supabase
          .from("orders")
          .select(
            "id, user_id, order_number, subtotal, shipping_fee, discount, total_price, payment_status, order_status, payment_scheme, dp_amount, paid_amount, settlement_opened_at, shipping_address, notes, created_at, updated_at",
          )
          .eq("id", params.orderId)
          .eq("user_id", user.id)
          .maybeSingle();
        if (orderError) throw orderError;
        if (!orderData) {
          if (isMounted) setOrder(null);
          return;
        }

        let loadedPaymentDetails: PaymentDetails | null = null;
        let loadedPaymentError = "";
        if (
          orderData.payment_status === "pending" ||
          orderData.payment_status === "partially_paid"
        ) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            try {
              const statusResponse = await fetch(
                `/api/payments/doku/status/${encodeURIComponent(orderData.id)}`,
                {
                  cache: "no-store",
                  headers: {
                    Authorization: `Bearer ${session.access_token}`,
                  },
                },
              );
              const statusBody: unknown = await statusResponse
                .json()
                .catch(() => null);
              if (statusResponse.ok) {
                loadedPaymentDetails = parseDokuPaymentDetails(statusBody);
              }
              if (!loadedPaymentDetails) {
                loadedPaymentError =
                  "Status pembayaran belum dapat diperbarui.";
              }
            } catch {
              loadedPaymentError = "Status pembayaran belum dapat diperbarui.";
            }
          }
        }

        const { data: itemData, error: itemsError } = await supabase
          .from("order_items")
          .select(
            "id, product_title, quantity, unit_price, subtotal, variant_sku_snapshot, variant_label_snapshot, variant_options_snapshot, products(po_status)",
          )
          .eq("order_id", orderData.id)
          .order("created_at", { ascending: true });
        if (itemsError) throw itemsError;

        const { data: shipmentData, error: shipmentError } = await supabase
          .from("shipments")
          .select("id, shipping_courier, tracking_number, current_status, updated_at")
          .eq("order_id", orderData.id)
          .maybeSingle();
        if (shipmentError) throw shipmentError;

        let shipmentLogData: ShipmentLog[] = [];
        if (shipmentData) {
          const { data: logs, error: logsError } = await supabase
            .from("shipment_logs")
            .select("id, status_title, location, description, created_at")
            .eq("shipment_id", shipmentData.id)
            .order("created_at", { ascending: true });
          if (logsError) throw logsError;
          shipmentLogData = logs ?? [];
        }

        if (isMounted) {
          setOrder(orderData);
          setItems(itemData ?? []);
          setShipment(shipmentData);
          setShipmentLogs(shipmentLogData);
          setPaymentDetails(loadedPaymentDetails);
          setPaymentError(loadedPaymentError);
        }
      } catch {
        if (isMounted) setLoadError(true);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadOrder();
    return () => {
      isMounted = false;
    };
  }, [params.orderId, router]);

  const displayedPaymentStatus = resolveDisplayedPaymentStatus(
    order?.payment_status ?? "pending",
    paymentDetails,
  );

  useEffect(() => {
    if (
      !order ||
      (displayedPaymentStatus !== "pending" &&
        displayedPaymentStatus !== "partially_paid")
    ) {
      return;
    }

    let isMounted = true;
    let isRefreshing = false;
    async function refreshPaymentStatus() {
      if (isRefreshing || document.visibilityState === "hidden") return;
      isRefreshing = true;
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) return;

        const response = await fetch(
          `/api/payments/doku/status/${encodeURIComponent(order.id)}`,
          {
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${session.access_token}`,
            },
          },
        );
        if (!response.ok) return;
        const details = parseDokuPaymentDetails(
          await response.json().catch(() => null),
        );
        if (isMounted && details) setPaymentDetails(details);
      } catch {
        // Keep the last known server status; the next poll can retry.
      } finally {
        isRefreshing = false;
      }
    }

    const intervalId = window.setInterval(
      () => void refreshPaymentStatus(),
      15_000,
    );
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshPaymentStatus();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [displayedPaymentStatus, order]);

  const isDpOrder =
    (paymentDetails?.paymentScheme ?? order?.payment_scheme) === "dp";
  const isPaymentDetailsStale = Boolean(
    order?.settlement_opened_at &&
      paymentDetails &&
      !paymentDetails.settlementOpenedAt,
  );
  const displayedShippingFee = isPaymentDetailsStale
    ? Number(order?.shipping_fee ?? 0)
    : (paymentDetails?.shippingFee ?? Number(order?.shipping_fee ?? 0));
  const displayedTotalPrice = isPaymentDetailsStale
    ? Number(order?.total_price ?? 0)
    : (paymentDetails?.totalPrice ?? Number(order?.total_price ?? 0));
  const paidAmount =
    paymentDetails?.paidAmount ?? Number(order?.paid_amount ?? 0);
  const remainingAmount = isPaymentDetailsStale
    ? displayedPaymentStatus === "paid"
      ? 0
      : Math.max(0, displayedTotalPrice - paidAmount)
    : (paymentDetails?.remainingAmount ??
      (displayedPaymentStatus === "paid"
        ? 0
        : Math.max(0, displayedTotalPrice - paidAmount)));
  const settlementOpenedAt =
    paymentDetails?.settlementOpenedAt ?? order?.settlement_opened_at ?? null;

  const addressData = order
    ? parseShippingAddress(order.shipping_address)
    : null;
  const addressLocation = addressData
    ? [
        addressData.address_line ?? "",
        [
          addressData.city ?? "",
          addressData.province ?? "",
          addressData.postal_code ?? "",
        ]
          .filter(Boolean)
          .join(" "),
      ].filter(Boolean)
    : [];
  async function continuePayment() {
    if (!order || startingPaymentRef.current) return;
    startingPaymentRef.current = true;
    setIsStartingPayment(true);
    setPaymentError("");
    try {
      const supabase = createClient();
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError || !session?.access_token) {
        router.replace("/login");
        return;
      }

      const response = await fetch("/api/payments/doku/create", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ orderId: order.id }),
      });
      const responseBody: unknown = await response.json().catch(() => null);
      if (
        !response.ok ||
        !isUnknownRecord(responseBody)
      ) {
        setPaymentError(
          isUnknownRecord(responseBody) &&
            typeof responseBody.error === "string"
            ? responseBody.error
            : "Pembayaran belum dapat dilanjutkan. Coba lagi sebentar.",
        );
        return;
      }

      let paymentUrl: string;
      try {
        paymentUrl = getDokuPaymentUrlFromResponse(responseBody);
      } catch {
        setPaymentError("Tautan pembayaran tidak valid. Hubungi dukungan.");
        return;
      }
      window.location.assign(paymentUrl);
    } catch {
      setPaymentError(
        "Pembayaran belum dapat dilanjutkan. Coba lagi sebentar.",
      );
    } finally {
      startingPaymentRef.current = false;
      setIsStartingPayment(false);
    }
  }

  return (
    <main className="mx-auto max-w-[980px] px-5 py-8 sm:px-8 lg:px-10">
      {isLoading ? (
        <div className="flex min-h-64 items-center justify-center gap-2 text-sm font-semibold text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" /> Memuat pesanan...
        </div>
      ) : loadError ? (
        <section className="rounded-xl border border-red-200 bg-red-50 px-5 py-12 text-center">
          <h1 className="text-lg font-extrabold text-red-800">
            Pesanan gagal dimuat
          </h1>
          <p className="mt-2 text-sm text-red-700">
            Silakan coba lagi beberapa saat.
          </p>
        </section>
      ) : !order ? (
        <section className="rounded-xl border border-slate-200 bg-white px-5 py-12 text-center">
          <PackageOpen className="mx-auto h-9 w-9 text-slate-400" />
          <h1 className="mt-4 text-lg font-extrabold text-[#0F3854]">
            Pesanan tidak ditemukan
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Pesanan tidak tersedia atau kamu tidak memiliki akses.
          </p>
          <Link
            href="/user/orders"
            className="mt-5 inline-flex min-h-10 items-center text-sm font-bold text-[#0F3854] hover:text-[#b86645]"
          >
            ← Kembali ke Pesanan
          </Link>
        </section>
      ) : (
        <>
          <Link
            href="/user/orders"
            className="mb-5 inline-flex min-h-10 items-center text-sm font-bold text-[#0F3854] hover:text-[#b86645]"
          >
            ← Kembali ke Pesanan
          </Link>
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#b86645]">
                Detail Pesanan
              </p>
              {(() => {
                const isPreorderOrder =
                  isDpOrder ||
                  items.some((item) => item.products?.po_status === "preorder");
                return (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide ${
                      isPreorderOrder
                        ? "border-amber-300 bg-amber-100 text-amber-800"
                        : "border-emerald-300 bg-emerald-100 text-emerald-800"
                    }`}
                  >
                    {isPreorderOrder ? "Pre-Order" : "Ready Stock"}
                  </span>
                );
              })()}
            </div>
            <h1 className="mt-2 break-words text-2xl font-extrabold text-[#0F3854] sm:text-3xl">
              {order.order_number}
            </h1>
            <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <p className="text-xs text-slate-500">Tanggal Order</p>
                <p className="mt-1 font-semibold text-slate-800">
                  {formatDate(order.created_at)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status Pembayaran</p>
                <p className="mt-1 font-semibold text-slate-800">
                  {paymentLabels[displayedPaymentStatus] ??
                    displayedPaymentStatus}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status Pesanan</p>
                <p className="mt-1 font-semibold text-slate-800">
                  {ORDER_STATUS_LABELS[order.order_status] ??
                    order.order_status}
                </p>
              </div>
            </div>
          </section>

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-5">
              <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Produk Pesanan
                </h2>
                <div className="mt-4 divide-y divide-slate-100">
                  {items.map((item) => (
                    <article
                      key={item.id}
                      className="py-4 first:pt-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="break-words text-sm font-bold text-slate-800">
                              {item.product_title}
                            </h3>
                            {item.products?.po_status && (
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                                  item.products.po_status === "preorder"
                                    ? "border-amber-300 bg-amber-100 text-amber-800"
                                    : "border-emerald-300 bg-emerald-100 text-emerald-800"
                                }`}
                              >
                                {item.products.po_status === "preorder"
                                  ? "Pre-Order"
                                  : "Ready Stock"}
                              </span>
                            )}
                          </div>
                          {item.variant_label_snapshot && item.variant_label_snapshot !== "Default" && (
                            <p className="mt-1 text-xs font-semibold text-slate-600">
                              Varian: {item.variant_label_snapshot}
                            </p>
                          )}
                          {item.variant_sku_snapshot && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              SKU: {item.variant_sku_snapshot}
                            </p>
                          )}
                          {Array.isArray(item.variant_options_snapshot) &&
                            item.variant_options_snapshot.length > 0 && (
                              <p className="mt-1 text-xs text-slate-500">
                                {item.variant_options_snapshot
                                  .map((option) => {
                                    if (!isRecord(option)) return "";
                                    const group = stringValue(option.group);
                                    const value = stringValue(option.value);
                                    return group && value ? `${group}: ${value}` : value;
                                  })
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                          <p className="mt-1 text-xs text-slate-500">
                            {item.quantity} × {formatCurrency(item.unit_price)}
                          </p>
                        </div>
                        <p className="shrink-0 text-sm font-extrabold text-[#0F3854]">
                          {formatCurrency(item.subtotal)}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Alamat Pengiriman
                </h2>
                {addressData ? (
                  <div className="mt-3 text-sm leading-6 text-slate-600">
                    {addressData.label && (
                      <p className="font-bold text-slate-800">
                        {addressData.label}
                      </p>
                    )}
                    <p className="font-semibold text-slate-700">
                      {addressData.recipient_name} · {addressData.phone_number}
                    </p>
                    {addressLocation.map((line) => (
                      <p key={line}>{line}</p>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    Alamat pengiriman tidak tersedia.
                  </p>
                )}
              </section>
            </div>

            <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-extrabold text-[#0F3854]">
                Rincian Pesanan
              </h2>
              <dl className="mt-4 space-y-3 border-b border-slate-100 pb-4 text-sm">
                <div className="flex justify-between gap-3 text-slate-600">
                  <dt>Subtotal</dt>
                  <dd className="font-semibold text-slate-800">
                    {formatCurrency(order.subtotal)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 text-slate-600">
                  <dt>Ongkir</dt>
                  <dd className="font-semibold text-slate-800">
                    {!isDpOrder &&
                    displayedPaymentStatus === "pending" &&
                    !settlementOpenedAt
                      ? "Menunggu input admin"
                      : formatCurrency(displayedShippingFee)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3 text-slate-600">
                  <dt>Discount</dt>
                  <dd className="font-semibold text-slate-800">
                    {formatCurrency(order.discount)}
                  </dd>
                </div>
              </dl>
              <div className="flex items-center justify-between gap-3 pt-4">
                <span className="font-extrabold text-[#0F3854]">Total</span>
                <span className="text-lg font-extrabold text-[#0F3854]">
                  {formatCurrency(displayedTotalPrice)}
                </span>
              </div>
              {isDpOrder && (
                <dl className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs">
                  {displayedPaymentStatus === "pending" &&
                    order.dp_amount !== null && (
                      <div className="flex justify-between gap-2 text-slate-600">
                        <dt>Tagihan DP (Tahap 1)</dt>
                        <dd className="font-bold text-[#0F3854]">
                          {formatCurrency(order.dp_amount)}
                        </dd>
                      </div>
                    )}
                  <div className="flex justify-between gap-2 text-slate-600">
                    <dt>DP Terbayar</dt>
                    <dd className="font-bold text-emerald-700">
                      {formatCurrency(paidAmount)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2 text-slate-600">
                    <dt>Sisa Pelunasan</dt>
                    <dd className="font-bold text-[#0F3854]">
                      {formatCurrency(remainingAmount)}
                    </dd>
                  </div>
                </dl>
              )}
              {displayedPaymentStatus === "pending" && (
                <>
                  {!isDpOrder && !settlementOpenedAt ? (
                    <p className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs font-semibold leading-relaxed text-sky-900">
                      Pesanan Anda sudah diterima dan sedang menunggu admin
                      menghitung ongkos kirim lokal. Tombol pembayaran akan
                      muncul setelah ongkos kirim ditambahkan.
                    </p>
                  ) : (
                    <>
                      {paymentDetails?.paymentExpiresAt && (
                        <p className="mt-4 text-xs text-slate-500">
                          Batas pembayaran:{" "}
                          {formatDate(paymentDetails.paymentExpiresAt)}
                        </p>
                      )}
                      {paymentError && (
                        <p
                          role="alert"
                          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                        >
                          {paymentError}
                        </p>
                      )}
                      {displayedPaymentStatus === "pending" &&
                      (!paymentDetails?.paymentExpiresAt ||
                        Date.parse(paymentDetails.paymentExpiresAt) >
                          Date.now()) ? (
                        <button
                          type="button"
                          onClick={() => void continuePayment()}
                          disabled={isStartingPayment}
                          className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F3854] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#174e70] disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          {isStartingPayment && (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          )}
                          {isStartingPayment
                            ? "Memuat pembayaran..."
                            : paymentDetails?.paymentUrl
                              ? isDpOrder
                                ? "Lanjutkan Pembayaran DP"
                                : "Lanjutkan Pembayaran"
                              : isDpOrder
                                ? "Bayar DP Sekarang"
                                : "Lanjutkan Pembayaran"}
                        </button>
                      ) : (
                        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                          Sesi pembayaran telah mencapai batas waktu. Status
                          akhir sedang menunggu konfirmasi DOKU.
                        </p>
                      )}
                    </>
                  )}
                </>
              )}
              {displayedPaymentStatus === "partially_paid" && (
                <>
                  {settlementOpenedAt ? (
                    <>
                      {paymentDetails?.paymentStatus === "pending" &&
                        paymentDetails.paymentExpiresAt && (
                          <p className="mt-4 text-xs text-slate-500">
                            Batas pelunasan:{" "}
                            {formatDate(paymentDetails.paymentExpiresAt)}
                          </p>
                        )}
                      {paymentError && (
                        <p
                          role="alert"
                          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"
                        >
                          {paymentError}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void continuePayment()}
                        disabled={isStartingPayment}
                        className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F3854] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#174e70] disabled:cursor-not-allowed disabled:bg-slate-300"
                      >
                        {isStartingPayment && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        {isStartingPayment
                          ? "Memuat pelunasan..."
                          : "Lunasi Sisa Pembayaran"}
                      </button>
                    </>
                  ) : (
                    <p className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5 text-xs font-semibold leading-relaxed text-sky-900">
                      DP Anda sudah diterima. Tombol pelunasan akan muncul
                      setelah barang PO tiba di gudang Indonesia.
                    </p>
                  )}
                </>
              )}
              <div className="mt-4 border-t border-slate-100 pt-4">
                <a
                  href={buildAdminWhatsAppUrl(order.order_number)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs font-bold text-emerald-800 transition hover:border-emerald-300 hover:bg-emerald-100"
                >
                  <MessageCircle
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  Tanya Admin via WhatsApp
                </a>
              </div>
            </aside>
          </div>

          <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <h2 className="text-base font-extrabold text-[#0F3854]">
              Status Pesanan
            </h2>
            {order.order_status === "cancelled" ? (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
                Pesanan Dibatalkan
              </div>
            ) : (
              <ol className="mt-5 grid gap-4 sm:grid-cols-5">
                {ORDER_TIMELINE_STEPS.map((step, index) => {
                  const progress = orderTimelineProgress(order.order_status);
                  const isComplete = index < progress;
                  const isCurrent = index === progress;
                  const Icon = isComplete
                    ? Check
                    : isCurrent
                      ? CircleDot
                      : Circle;

                  return (
                    <li
                      key={step.status}
                      aria-current={isCurrent ? "step" : undefined}
                      className="flex items-start gap-3 sm:flex-col sm:gap-2"
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isComplete ? "bg-emerald-100 text-emerald-700" : isCurrent ? "bg-[#eaf3f8] text-[#0F3854]" : "bg-slate-100 text-slate-400"}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="pt-1 sm:pt-0">
                        <span
                          className={`block text-sm font-semibold leading-snug ${isComplete || isCurrent ? "text-[#0F3854]" : "text-slate-400"}`}
                        >
                          {step.label}
                          {isCurrent && (
                            <span className="ml-1 text-xs font-normal text-slate-500">
                              (Saat ini)
                            </span>
                          )}
                        </span>
                        {step.description && (
                          <span
                            className={`mt-1 block text-xs leading-relaxed ${isComplete || isCurrent ? "text-slate-500" : "text-slate-400"}`}
                          >
                            {step.description}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
          <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Truck
                  className="h-4 w-4 text-[#0F3854]"
                  aria-hidden="true"
                />
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Informasi Pengiriman
                </h2>
              </div>
              {shipment?.tracking_number && (
                <a
                  href={buildCourierTrackingUrl(
                    shipment.shipping_courier,
                    shipment.tracking_number,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0F3854] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#174e70]"
                >
                  Lacak Paket
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
            {!shipment ? (
              <p className="mt-3 text-sm text-slate-500">
                Nomor resi dan riwayat pengiriman belum tersedia.
              </p>
            ) : (
              <>
                <dl className="mt-4 grid gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-slate-500">Nama Kurir</dt>
                    <dd className="mt-1 font-bold text-slate-800">
                      {shipment.shipping_courier || "-"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Nomor Resi</dt>
                    <dd className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="break-all font-bold text-slate-800">
                        {shipment.tracking_number}
                      </span>
                      {shipment.tracking_number && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyTracking(shipment.tracking_number)
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-bold transition ${
                            copiedTracking
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-slate-200 bg-white text-[#0F3854] hover:border-[#3c8aba] hover:bg-sky-50"
                          }`}
                        >
                          {copiedTracking ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Tersalin
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              Salin Resi
                            </>
                          )}
                        </button>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Status Pengiriman</dt>
                    <dd className="mt-1 font-bold text-slate-800">
                      {shipmentStatusLabel(shipment.current_status)}
                    </dd>
                  </div>
                </dl>
                {shipmentLogs.length > 0 ? (
                  <ol className="mt-5 space-y-4 border-l border-slate-200 pl-4">
                    {shipmentLogs.map((log) => (
                      <li key={log.id} className="relative">
                        <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-[#3c8aba]" />
                        <p className="font-bold text-slate-800">
                          {shipmentStatusLabel(log.status_title)}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatDate(log.created_at)}
                          {log.location ? ` · ${log.location}` : ""}
                        </p>
                        {log.description && (
                          <p className="mt-1 text-sm text-slate-600">
                            {log.description}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-4 text-sm text-slate-500">
                    Belum ada riwayat perjalanan pengiriman.
                  </p>
                )}
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
