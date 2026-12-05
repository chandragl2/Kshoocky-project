"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Check, Circle, CircleDot, Loader2, PackageOpen, Truck } from "lucide-react";
import { formatCurrency } from "@/lib/format-currency";
import { createClient } from "@/lib/supabase/client";
import type { Database, Json } from "@/lib/supabase/database";
import {
  canTransitionOrderStatus,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_OPTIONS,
  ORDER_TIMELINE_STEPS,
  orderTimelineProgress,
  type OrderStatus,
} from "@/lib/order-status";

type Order = Pick<
  Database["public"]["Tables"]["orders"]["Row"],
  | "id"
  | "user_id"
  | "order_number"
  | "subtotal"
  | "shipping_fee"
  | "discount"
  | "total_price"
  | "payment_status"
  | "order_status"
  | "payment_scheme"
  | "dp_amount"
  | "paid_amount"
  | "settlement_opened_at"
  | "shipping_address"
  | "created_at"
  | "updated_at"
>;
type CustomerProfile = Pick<
  Database["public"]["Tables"]["profiles"]["Row"],
  "full_name" | "phone_number"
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

type Shipment = Pick<
  Database["public"]["Tables"]["shipments"]["Row"],
  "id" | "shipping_courier" | "tracking_number" | "current_status" | "updated_at"
>;

const COURIER_PRESETS = [
  "JNE",
  "J&T Express",
  "SiCepat",
  "AnterAja",
  "Paxel",
  "GoSend",
  "GrabExpress",
] as const;

const paymentLabels: Record<string, string> = {
  pending: "Menunggu Pembayaran",
  partially_paid: "DP Lunas (Menunggu Pelunasan)",
  paid: "Dibayar",
  failed: "Gagal",
  refunded: "Refund",
  expired: "Kedaluwarsa",
};

function isRecord(value: Json): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: Json | undefined) {
  return typeof value === "string" ? value : "";
}

function parseAddress(value: Json): ShippingAddress | null {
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

function formatDate(value: string) {
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export default function AdminOrderDetails() {
  const params = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [customerProfile, setCustomerProfile] =
    useState<CustomerProfile | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [shipment, setShipment] = useState<Shipment | null>(null);
  const [isShipFormOpen, setIsShipFormOpen] = useState(false);
  const [shippingCourier, setShippingCourier] = useState("");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSettlementFormOpen, setIsSettlementFormOpen] = useState(false);
  const [settlementShippingFeeInput, setSettlementShippingFeeInput] =
    useState("0");
  const [isOpeningSettlement, setIsOpeningSettlement] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadOrder = useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const supabase = createClient();
      const { data: orderData, error: orderError } = await supabase
        .from("orders")
        .select(
          "id, user_id, order_number, subtotal, shipping_fee, discount, total_price, payment_status, order_status, payment_scheme, dp_amount, paid_amount, settlement_opened_at, shipping_address, created_at, updated_at",
        )
        .eq("id", params.orderId)
        .maybeSingle();
      if (orderError) throw orderError;
      if (!orderData) {
        setOrder(null);
        setCustomerProfile(null);
        setItems([]);
        setShipment(null);
        return;
      }

      const [itemsResult, profileResult, shipmentResult] = await Promise.all([
        supabase
          .from("order_items")
          .select(
            "id, product_title, quantity, unit_price, subtotal, variant_sku_snapshot, variant_label_snapshot, variant_options_snapshot, products(po_status)",
          )
          .eq("order_id", orderData.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("profiles")
          .select("full_name, phone_number")
          .eq("id", orderData.user_id)
          .maybeSingle(),
        supabase
          .from("shipments")
          .select("id, shipping_courier, tracking_number, current_status, updated_at")
          .eq("order_id", orderData.id)
          .maybeSingle(),
      ]);
      if (itemsResult.error) throw itemsResult.error;

      setOrder(orderData);
      setCustomerProfile(profileResult.error ? null : profileResult.data);
      setItems(itemsResult.data ?? []);
      setShipment(shipmentResult.error ? null : shipmentResult.data);
    } catch {
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, [params.orderId]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  function openShipForm() {
    setShippingCourier(shipment?.shipping_courier ?? "");
    setTrackingNumber(shipment?.tracking_number ?? "");
    setError("");
    setNotice("");
    setIsShipFormOpen(true);
  }

  async function submitShipOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || isSaving) return;

    const trimmedCourier = shippingCourier.trim();
    const trimmedTracking = trackingNumber.trim();
    if (!trimmedCourier || !trimmedTracking) {
      setError("Nama kurir dan nomor resi wajib diisi.");
      return;
    }

    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: shipError } = await supabase.rpc("admin_ship_order", {
        p_order_id: order.id,
        p_shipping_courier: trimmedCourier,
        p_tracking_number: trimmedTracking,
      });
      if (shipError) {
        if (shipError.code === "23505") {
          setError("Nomor resi sudah digunakan pada pesanan lain.");
          return;
        }
        throw shipError;
      }

      setIsShipFormOpen(false);
      setNotice("Kurir, nomor resi, dan status pengiriman berhasil disimpan.");
      await loadOrder();
    } catch {
      setError("Data pengiriman gagal disimpan. Pastikan pesanan sudah dibayar dan coba lagi.");
    } finally {
      setIsSaving(false);
    }
  }

  function openSettlementForm() {
    const initialFee = Math.max(0, Math.trunc(Number(order?.shipping_fee ?? 0)));
    setSettlementShippingFeeInput(String(initialFee));
    setError("");
    setNotice("");
    setIsSettlementFormOpen(true);
  }

  function parseSettlementShippingFee(raw: string): number | null {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    if (!/^\d+$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 999_999_999_999) {
      return null;
    }
    return parsed;
  }

  async function openOrderSettlement(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!order || isOpeningSettlement || isSaving) return;

    const parsedShippingFee = parseSettlementShippingFee(
      settlementShippingFeeInput,
    );
    if (parsedShippingFee === null) {
      setError(
        "Ongkos kirim lokal harus berupa bilangan bulat Rupiah (0 atau lebih).",
      );
      return;
    }

    const previewTotal =
      Number(order.subtotal) + parsedShippingFee - Number(order.discount);
    const previewRemaining = Math.max(
      0,
      previewTotal - Number(order.paid_amount),
    );
    const isFullScheme = order.payment_scheme === "full";
    if (isFullScheme ? previewTotal <= 0 : previewRemaining <= 0) {
      setError(
        isFullScheme
          ? "Total tagihan harus lebih besar dari Rp 0."
          : "Sisa pelunasan harus lebih besar dari Rp 0.",
      );
      return;
    }

    const confirmMessage = isFullScheme
      ? `Simpan ongkos kirim ${formatCurrency(parsedShippingFee)} dan buka pembayaran untuk pesanan ${order.order_number}? Total tagihan ke customer: ${formatCurrency(previewTotal)}.`
      : `Buka tagihan pelunasan untuk pesanan ${order.order_number} dengan ongkir ${formatCurrency(parsedShippingFee)}? Total sisa pelunasan yang ditagihkan ke customer: ${formatCurrency(previewRemaining)}.`;

    if (!window.confirm(confirmMessage)) {
      return;
    }

    setIsOpeningSettlement(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const { error: settlementError } = await supabase.rpc(
        "admin_open_order_settlement",
        {
          p_order_id: order.id,
          p_shipping_fee: parsedShippingFee,
        },
      );
      if (settlementError) throw settlementError;

      setIsSettlementFormOpen(false);
      setNotice(
        isFullScheme
          ? "Ongkos kirim lokal tersimpan dan pembayaran DOKU untuk customer berhasil dibuka."
          : "Ongkos kirim lokal tersimpan dan tagihan pelunasan berhasil dibuka.",
      );
      await loadOrder();
    } catch {
      setError(
        isFullScheme
          ? "Pembayaran gagal dibuka. Pastikan belum ada sesi pembayaran aktif dan coba lagi."
          : "Tagihan pelunasan gagal dibuka. Pastikan belum ada sesi pembayaran pelunasan yang aktif dan coba lagi.",
      );
    } finally {
      setIsOpeningSettlement(false);
    }
  }

  async function updateOrderStatus(nextStatus: OrderStatus) {
    if (!order || isSaving || nextStatus === order.order_status) return;
    if (!canTransitionOrderStatus(order.order_status, nextStatus)) {
      setError("Perubahan status tersebut tidak diizinkan.");
      return;
    }

    if (nextStatus === "shipped") {
      openShipForm();
      return;
    }

    const nextLabel = ORDER_STATUS_LABELS[nextStatus] ?? nextStatus;
    if (
      !window.confirm(
        `Ubah status pesanan ${order.order_number} menjadi "${nextLabel}"?`,
      )
    ) {
      return;
    }

    setIsSaving(true);
    setError("");
    setNotice("");
    try {
      const supabase = createClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError || !user) throw new Error("not-admin");

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError || profile?.role !== "admin") {
        throw new Error("not-admin");
      }

      const { error: updateError } = await supabase.rpc(
        "admin_update_order_status",
        {
          p_order_id: order.id,
          p_order_status: nextStatus,
        },
      );
      if (updateError) throw new Error("update-failed");

      setNotice("Status pesanan berhasil diperbarui.");
      await loadOrder();
    } catch {
      setError("Status pesanan gagal diperbarui. Silakan coba lagi.");
    } finally {
      setIsSaving(false);
    }
  }
  const address = order ? parseAddress(order.shipping_address) : null;
  const addressParts = address
    ? [
        address.address_line,
        address.city,
        address.province,
        address.postal_code,
      ].filter(Boolean)
    : [];
  const customerName =
    customerProfile?.full_name?.trim() ||
    address?.recipient_name?.trim() ||
    "Nama customer tidak tersedia";
  const customerPhone =
    customerProfile?.phone_number?.trim() ||
    address?.phone_number?.trim() ||
    "Tidak tersedia";

  return (
    <main className="mx-auto max-w-[1180px] px-4 py-7 text-slate-700 sm:px-6 lg:px-10">
      <Link
        href="/admin/orders"
        className="mb-5 inline-flex min-h-10 items-center text-sm font-bold text-[#0F3854] hover:text-[#b86645]"
      >
        ← Kembali ke Pesanan
      </Link>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700"
        >
          {notice}
        </div>
      )}

      {isLoading ? (
        <div className="flex min-h-64 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" /> Memuat detail pesanan...
        </div>
      ) : loadError ? (
        <section className="rounded-xl border border-red-200 bg-red-50 px-5 py-12 text-center">
          <p className="text-sm font-semibold text-red-700">
            Detail pesanan gagal dimuat. Silakan coba lagi.
          </p>
          <button
            type="button"
            onClick={() => void loadOrder()}
            className="mt-4 rounded-lg bg-[#0F3854] px-4 py-2.5 text-sm font-bold text-white"
          >
            Coba Lagi
          </button>
        </section>
      ) : !order ? (
        <section className="rounded-xl border border-slate-200 bg-white px-5 py-12 text-center">
          <PackageOpen className="mx-auto h-9 w-9 text-slate-400" />
          <h1 className="mt-4 text-lg font-extrabold text-[#0F3854]">
            Pesanan tidak ditemukan
          </h1>
        </section>
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#b86645]">
                  Detail Pesanan
                </p>
                <h1 className="mt-2 break-all text-2xl font-extrabold text-[#0F3854] sm:text-3xl">
                  {order.order_number}
                </h1>
                <p className="mt-2 text-sm text-slate-500">
                  {formatDate(order.created_at)}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {(() => {
                    const isPreorderOrder =
                      order.payment_scheme === "dp" ||
                      items.some(
                        (item) => item.products?.po_status === "preorder",
                      );
                    const typeLabel = isPreorderOrder
                      ? order.payment_scheme === "dp"
                        ? "Pre-Order (DP)"
                        : "Pre-Order (Full)"
                      : "Ready Stock";
                    return (
                      <span
                        className={`rounded-full border px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide ${
                          isPreorderOrder
                            ? "border-amber-300 bg-amber-100 text-amber-800"
                            : "border-emerald-300 bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {typeLabel}
                      </span>
                    );
                  })()}
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                    Pembayaran:{" "}
                    {paymentLabels[order.payment_status] ??
                      order.payment_status}
                  </span>
                  <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800">
                    Pesanan:{" "}
                    {ORDER_STATUS_LABELS[order.order_status] ??
                      order.order_status}
                  </span>
                </div>
              </div>
              <div className="w-full lg:max-w-xs">
                <label
                  htmlFor="order-status"
                  className="text-xs font-bold uppercase tracking-wide text-slate-500"
                >
                  Ubah Status Pesanan
                </label>
                <select
                  id="order-status"
                  value={order.order_status}
                  disabled={isSaving}
                  onChange={(event) =>
                    void updateOrderStatus(event.target.value as OrderStatus)
                  }
                  className="mt-2 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-[#0F3854] outline-none focus:border-[#E5B869] disabled:bg-slate-100"
                >
                  {ORDER_STATUS_OPTIONS.map(({ value, label }) => (
                    <option
                      key={value}
                      value={value}
                      disabled={
                        !canTransitionOrderStatus(order.order_status, value)
                      }
                    >
                      {label}
                    </option>
                  ))}
                </select>
                {isSaving && (
                  <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Menyimpan
                    status...
                  </p>
                )}
              </div>
            </div>

            {isShipFormOpen && (
              <form
                onSubmit={(event) => void submitShipOrder(event)}
                className="mt-5 rounded-xl border border-sky-200 bg-sky-50/60 p-4 sm:p-5"
              >
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#0F3854]">
                  <Truck className="h-4 w-4 text-[#3c8aba]" />
                  Input Nama Kurir &amp; Nomor Resi Pengiriman
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Isi kurir dan nomor resi lokal sebelum mengubah status pesanan menjadi Dikirim.
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {COURIER_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setShippingCourier(preset)}
                      className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                        shippingCourier === preset
                          ? "border-[#0F3854] bg-[#0F3854] text-white"
                          : "border-slate-200 bg-white text-slate-700 hover:border-[#3c8aba]"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="shipping-courier"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Nama Kurir
                    </label>
                    <input
                      id="shipping-courier"
                      type="text"
                      value={shippingCourier}
                      onChange={(event) => setShippingCourier(event.target.value)}
                      placeholder="Contoh: JNE, J&T Express, SiCepat"
                      maxLength={100}
                      required
                      disabled={isSaving}
                      className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#3c8aba]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tracking-number"
                      className="block text-xs font-bold text-slate-700"
                    >
                      Nomor Resi
                    </label>
                    <input
                      id="tracking-number"
                      type="text"
                      value={trackingNumber}
                      onChange={(event) => setTrackingNumber(event.target.value)}
                      placeholder="Masukkan nomor resi pengiriman"
                      maxLength={128}
                      required
                      disabled={isSaving}
                      className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#3c8aba]"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#0F3854] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#174e70] disabled:bg-slate-300"
                  >
                    {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Simpan Resi &amp; Tandai Dikirim
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsShipFormOpen(false)}
                    className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
                  >
                    Batal
                  </button>
                </div>
              </form>
            )}
          </section>

          <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-5">
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Customer
                </h2>
                <p className="mt-3 text-sm font-bold text-slate-800">
                  {customerName}
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  WhatsApp: {customerPhone}
                </p>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Alamat Pengiriman
                </h2>
                {address ? (
                  <div className="mt-3 text-sm leading-6 text-slate-600">
                    {address.label && (
                      <p className="font-bold text-slate-800">
                        {address.label}
                      </p>
                    )}
                    {address.recipient_name && (
                      <p className="font-semibold text-slate-800">
                        {address.recipient_name}
                      </p>
                    )}
                    {address.phone_number && <p>{address.phone_number}</p>}
                    {addressParts.map((part, index) => (
                      <p key={`${part}-${index}`}>{part}</p>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    Snapshot alamat tidak tersedia.
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Produk Pesanan
                </h2>
                {items.length ? (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                          <th className="py-3 pr-3 font-bold">Produk</th>
                          <th className="px-3 py-3 text-right font-bold">
                            Jumlah
                          </th>
                          <th className="px-3 py-3 text-right font-bold">
                            Harga Satuan
                          </th>
                          <th className="py-3 pl-3 text-right font-bold">
                            Subtotal
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item) => (
                          <tr
                            key={item.id}
                            className="border-b border-slate-100 last:border-0"
                          >
                            <td className="py-4 pr-3 font-semibold text-slate-800">
                              <div className="flex flex-wrap items-center gap-2">
                                <span>{item.product_title}</span>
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
                                  {item.variant_label_snapshot}
                                </p>
                              )}
                              {item.variant_sku_snapshot && (
                                <p className="mt-1 text-[11px] font-normal text-slate-500">
                                  SKU: {item.variant_sku_snapshot}
                                </p>
                              )}
                              {Array.isArray(item.variant_options_snapshot) &&
                                item.variant_options_snapshot.length > 0 && (
                                  <p className="mt-1 text-xs font-normal text-slate-500">
                                    {item.variant_options_snapshot
                                      .map((option) => {
                                        if (typeof option !== "object" || option === null || Array.isArray(option)) return "";
                                        const group = typeof option.group === "string" ? option.group : "";
                                        const value = typeof option.value === "string" ? option.value : "";
                                        return group && value ? `${group}: ${value}` : value;
                                      })
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                )}
                            </td>
                            <td className="px-3 py-4 text-right">
                              {item.quantity}
                            </td>
                            <td className="px-3 py-4 text-right">
                              {formatCurrency(item.unit_price)}
                            </td>
                            <td className="py-4 pl-3 text-right font-bold text-[#0F3854]">
                              {formatCurrency(item.subtotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="py-8 text-center text-sm text-slate-500">
                    Tidak ada item pada pesanan ini.
                  </p>
                )}
              </section>
            </div>

            <div className="space-y-5">
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Ringkasan
                </h2>
                <dl className="mt-4 space-y-3 border-b border-slate-100 pb-4 text-sm">
                  <div className="flex justify-between gap-3 text-slate-600">
                    <dt>Subtotal</dt>
                    <dd className="font-semibold text-slate-800">
                      {formatCurrency(order.subtotal)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 text-slate-600">
                    <dt>Diskon</dt>
                    <dd className="font-semibold text-slate-800">
                      {formatCurrency(order.discount)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 text-slate-600">
                    <dt>Ongkir</dt>
                    <dd className="font-semibold text-slate-800">
                      {formatCurrency(order.shipping_fee)}
                    </dd>
                  </div>
                </dl>
                <div className="flex justify-between gap-3 pt-4">
                  <span className="font-extrabold text-[#0F3854]">Total</span>
                  <span className="text-lg font-extrabold text-[#0F3854]">
                    {formatCurrency(order.total_price)}
                  </span>
                </div>
                {order.payment_scheme === "dp" && (
                  <div className="mt-4 space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3.5 text-sm">
                    <p className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
                      Ringkasan Down Payment (DP)
                    </p>
                    <dl className="space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2 text-slate-600">
                        <dt>Total Harga Penuh</dt>
                        <dd className="font-bold text-slate-800">
                          {formatCurrency(order.total_price)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2 text-slate-600">
                        <dt>DP Terbayar</dt>
                        <dd className="font-bold text-emerald-700">
                          {formatCurrency(order.paid_amount)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2 text-slate-600">
                        <dt>Sisa Tagihan</dt>
                        <dd className="font-bold text-[#0F3854]">
                          {formatCurrency(
                            Math.max(
                              0,
                              Number(order.total_price) -
                                Number(order.paid_amount),
                            ),
                          )}
                        </dd>
                      </div>
                    </dl>
                    {order.payment_status === "partially_paid" &&
                      !order.settlement_opened_at &&
                      (!isSettlementFormOpen ? (
                        <button
                          type="button"
                          onClick={openSettlementForm}
                          disabled={isOpeningSettlement || isSaving}
                          className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0F3854] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#174e70] disabled:bg-slate-300"
                        >
                          Buka Tagihan Pelunasan
                        </button>
                      ) : (
                        <form
                          onSubmit={(event) => void openOrderSettlement(event)}
                          className="mt-2 space-y-3 rounded-lg border border-amber-300 bg-white p-3"
                        >
                          <div>
                            <label
                              htmlFor="settlement-shipping-fee"
                              className="block text-xs font-bold text-[#0F3854]"
                            >
                              Ongkos Kirim Lokal (Rp)
                            </label>
                            <input
                              id="settlement-shipping-fee"
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              value={settlementShippingFeeInput}
                              onChange={(event) =>
                                setSettlementShippingFeeInput(
                                  event.target.value,
                                )
                              }
                              placeholder="0"
                              disabled={isOpeningSettlement || isSaving}
                              className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#3c8aba]"
                            />
                            <p className="mt-1 text-[11px] text-slate-500">
                              Isi 0 jika gratis ongkir.
                            </p>
                          </div>
                          {(() => {
                            const parsedFee = parseSettlementShippingFee(
                              settlementShippingFeeInput,
                            );
                            if (parsedFee === null) {
                              return (
                                <p className="text-[11px] font-semibold text-red-700">
                                  Masukkan angka bulat Rupiah (0 atau lebih).
                                </p>
                              );
                            }
                            const previewTotal =
                              Number(order.subtotal) +
                              parsedFee -
                              Number(order.discount);
                            const previewRemaining = Math.max(
                              0,
                              previewTotal - Number(order.paid_amount),
                            );
                            return (
                              <dl className="space-y-1 rounded-md border border-slate-100 bg-slate-50 p-2.5 text-xs">
                                <div className="flex justify-between gap-2 text-slate-600">
                                  <dt>Total Pesanan Baru</dt>
                                  <dd className="font-bold text-slate-800">
                                    {formatCurrency(previewTotal)}
                                  </dd>
                                </div>
                                <div className="flex justify-between gap-2 text-slate-600">
                                  <dt>Sisa Pelunasan ke Customer</dt>
                                  <dd className="font-extrabold text-[#0F3854]">
                                    {formatCurrency(previewRemaining)}
                                  </dd>
                                </div>
                              </dl>
                            );
                          })()}
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="submit"
                              disabled={isOpeningSettlement || isSaving}
                              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F3854] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#174e70] disabled:bg-slate-300"
                            >
                              {isOpeningSettlement && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              )}
                              {isOpeningSettlement
                                ? "Menyimpan..."
                                : "Simpan & Buka Pelunasan"}
                            </button>
                            <button
                              type="button"
                              disabled={isOpeningSettlement || isSaving}
                              onClick={() => setIsSettlementFormOpen(false)}
                              className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
                            >
                              Batal
                            </button>
                          </div>
                        </form>
                      ))}
                    {order.payment_status === "partially_paid" &&
                      order.settlement_opened_at && (
                        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800">
                          Tagihan pelunasan dibuka pada{" "}
                          {formatDate(order.settlement_opened_at)}.
                        </p>
                      )}
                  </div>
                )}
                {order.payment_scheme === "full" &&
                  order.payment_status === "pending" &&
                  order.order_status !== "cancelled" && (
                    <div className="mt-4 space-y-2.5 rounded-lg border border-sky-200 bg-sky-50/60 p-3.5 text-sm">
                      <p className="text-xs font-extrabold uppercase tracking-wide text-[#0F3854]">
                        Ongkos Kirim &amp; Pembukaan Pembayaran
                      </p>
                      {!order.settlement_opened_at ? (
                        !isSettlementFormOpen ? (
                          <>
                            <p className="text-xs leading-relaxed text-slate-600">
                              Pesanan Full Payment ini menunggu ongkos kirim
                              lokal sebelum customer dapat membayar via DOKU.
                            </p>
                            <button
                              type="button"
                              onClick={openSettlementForm}
                              disabled={isOpeningSettlement || isSaving}
                              className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#0F3854] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#174e70] disabled:bg-slate-300"
                            >
                              Input Ongkir &amp; Buka Pembayaran
                            </button>
                          </>
                        ) : (
                          <form
                            onSubmit={(event) => void openOrderSettlement(event)}
                            className="space-y-3 rounded-lg border border-sky-300 bg-white p-3"
                          >
                            <div>
                              <label
                                htmlFor="full-settlement-shipping-fee"
                                className="block text-xs font-bold text-[#0F3854]"
                              >
                                Ongkos Kirim Lokal (Rp)
                              </label>
                              <input
                                id="full-settlement-shipping-fee"
                                type="number"
                                min={0}
                                step={1}
                                inputMode="numeric"
                                value={settlementShippingFeeInput}
                                onChange={(event) =>
                                  setSettlementShippingFeeInput(
                                    event.target.value,
                                  )
                                }
                                placeholder="0"
                                disabled={isOpeningSettlement || isSaving}
                                className="mt-1 min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#3c8aba]"
                              />
                              <p className="mt-1 text-[11px] text-slate-500">
                                Isi 0 jika gratis ongkir.
                              </p>
                            </div>
                            {(() => {
                              const parsedFee = parseSettlementShippingFee(
                                settlementShippingFeeInput,
                              );
                              if (parsedFee === null) {
                                return (
                                  <p className="text-[11px] font-semibold text-red-700">
                                    Masukkan angka bulat Rupiah (0 atau lebih).
                                  </p>
                                );
                              }
                              const previewTotal =
                                Number(order.subtotal) +
                                parsedFee -
                                Number(order.discount);
                              return (
                                <dl className="space-y-1 rounded-md border border-slate-100 bg-slate-50 p-2.5 text-xs">
                                  <div className="flex justify-between gap-2 text-slate-600">
                                    <dt>Total Tagihan ke Customer</dt>
                                    <dd className="font-extrabold text-[#0F3854]">
                                      {formatCurrency(previewTotal)}
                                    </dd>
                                  </div>
                                </dl>
                              );
                            })()}
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="submit"
                                disabled={isOpeningSettlement || isSaving}
                                className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F3854] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#174e70] disabled:bg-slate-300"
                              >
                                {isOpeningSettlement && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                )}
                                {isOpeningSettlement
                                  ? "Menyimpan..."
                                  : "Simpan Ongkir & Buka Pembayaran"}
                              </button>
                              <button
                                type="button"
                                disabled={isOpeningSettlement || isSaving}
                                onClick={() => setIsSettlementFormOpen(false)}
                                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
                              >
                                Batal
                              </button>
                            </div>
                          </form>
                        )
                      ) : (
                        <p className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800">
                          Ongkir tersimpan &amp; pembayaran dibuka pada{" "}
                          {formatDate(order.settlement_opened_at)}.
                        </p>
                      )}
                    </div>
                  )}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-[#0F3854]">
                    Informasi Pengiriman
                  </h2>
                  {order.order_status === "shipped" && (
                    <button
                      type="button"
                      onClick={openShipForm}
                      className="text-xs font-bold text-[#3c8aba] hover:underline"
                    >
                      Ubah Resi
                    </button>
                  )}
                </div>
                {shipment ? (
                  <dl className="mt-3 space-y-2.5 text-sm">
                    <div>
                      <dt className="text-xs text-slate-500">Kurir</dt>
                      <dd className="mt-0.5 font-bold text-slate-800">
                        {shipment.shipping_courier || "Belum diisi"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-500">Nomor Resi</dt>
                      <dd className="mt-0.5 break-all font-bold text-slate-800">
                        {shipment.tracking_number}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    Kurir dan nomor resi belum diinput.
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                <h2 className="text-base font-extrabold text-[#0F3854]">
                  Timeline Status
                </h2>
                {order.order_status === "cancelled" ? (
                  <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-bold text-red-700">
                    Pesanan Dibatalkan
                  </p>
                ) : (
                  <ol className="mt-4 space-y-3">
                    {ORDER_TIMELINE_STEPS.map((step, index) => {
                      const progress = orderTimelineProgress(
                        order.order_status,
                      );
                      const complete = index < progress;
                      const current = index === progress;
                      const Icon = complete
                        ? Check
                        : current
                          ? CircleDot
                          : Circle;
                      return (
                        <li key={step.status} className="flex items-center gap-3">
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-full ${complete ? "bg-emerald-100 text-emerald-700" : current ? "bg-[#eaf3f8] text-[#0F3854]" : "bg-slate-100 text-slate-400"}`}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span
                            className={`text-sm font-semibold ${complete || current ? "text-[#0F3854]" : "text-slate-400"}`}
                          >
                            {step.label}
                            {current ? " (Saat ini)" : ""}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </main>
  );
}
