"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ClipboardList,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Database, Json } from "@/lib/supabase/database";

type RecapRow =
  Database["public"]["Functions"]["admin_get_supplier_recap"]["Returns"][number];
type StatusFilter = "all_active" | "pending" | "processing";

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all_active", label: "Semua Aktif (Pending & Diproses)" },
  { value: "pending", label: "Menunggu Diproses" },
  { value: "processing", label: "Sedang Dibelanjakan" },
];

function formatOptionsSnapshot(value: Json | null): string {
  if (!Array.isArray(value) || value.length === 0) return "";
  return value
    .map((option) => {
      if (typeof option !== "object" || option === null || Array.isArray(option)) {
        return "";
      }
      const group = typeof option.group === "string" ? option.group : "";
      const val = typeof option.value === "string" ? option.value : "";
      return group && val ? `${group}: ${val}` : val;
    })
    .filter(Boolean)
    .join(" · ");
}

function escapeCsvCell(value: string | number): string {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export default function AdminSupplierRecapPage() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all_active");
  const [searchQuery, setSearchQuery] = useState("");
  const [rows, setRows] = useState<RecapRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [copied, setCopied] = useState(false);

  const loadRecap = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("admin_get_supplier_recap", {
        p_order_status: statusFilter,
      });
      if (error) throw error;
      setRows(data ?? []);
    } catch {
      setLoadError("Gagal memuat rekap belanja supplier. Silakan coba lagi.");
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadRecap();
  }, [loadRecap]);

  const filteredRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) => {
      const optionsText = formatOptionsSnapshot(row.variant_options_snapshot);
      return (
        row.product_title.toLowerCase().includes(query) ||
        (row.variant_sku_snapshot ?? "").toLowerCase().includes(query) ||
        (row.variant_label_snapshot ?? "").toLowerCase().includes(query) ||
        optionsText.toLowerCase().includes(query) ||
        row.order_numbers.some((num) => num.toLowerCase().includes(query))
      );
    });
  }, [rows, searchQuery]);

  const totalUnits = useMemo(
    () =>
      filteredRows.reduce((sum, row) => sum + Number(row.total_quantity || 0), 0),
    [filteredRows],
  );

  async function handleCopyList() {
    if (filteredRows.length === 0) return;
    const filterLabel =
      STATUS_FILTERS.find((item) => item.value === statusFilter)?.label ??
      statusFilter;
    const lines = [
      `REKAP BELANJA SUPPLIER KSHOOCKY (${filterLabel})`,
      `Total Varian: ${filteredRows.length} | Total Qty: ${totalUnits} pcs`,
      "",
      ...filteredRows.map((row, index) => {
        const sku = row.variant_sku_snapshot ? `[${row.variant_sku_snapshot}] ` : "";
        const variant =
          row.variant_label_snapshot && row.variant_label_snapshot !== "Default"
            ? ` - ${row.variant_label_snapshot}`
            : "";
        const options = formatOptionsSnapshot(row.variant_options_snapshot);
        const optionsPart = options ? ` (${options})` : "";
        return `${index + 1}. ${sku}${row.product_title}${variant}${optionsPart} x ${row.total_quantity} pcs [${row.order_numbers.join(", ")}]`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setLoadError("Gagal menyalin ke clipboard browser.");
    }
  }

  function handleExportCsv() {
    if (filteredRows.length === 0) return;
    const headers = [
      "SKU",
      "Produk",
      "Varian",
      "Opsi Varian",
      "Total Qty",
      "Jumlah Order",
      "Nomor Order",
    ];
    const csvLines = [
      headers.map(escapeCsvCell).join(","),
      ...filteredRows.map((row) =>
        [
          row.variant_sku_snapshot ?? "",
          row.product_title,
          row.variant_label_snapshot ?? "",
          formatOptionsSnapshot(row.variant_options_snapshot),
          row.total_quantity,
          row.order_count,
          row.order_numbers.join("; "),
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];
    const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `rekap-belanja-supplier-${statusFilter}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto max-w-[1180px] px-4 py-7 text-slate-700 sm:px-6 lg:px-10">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/admin"
            className="inline-flex min-h-10 items-center text-sm font-bold text-[#0F3854] hover:text-[#b86645]"
          >
            ← Kembali ke Admin
          </Link>
          <Link
            href="/admin/orders"
            className="inline-flex min-h-10 items-center text-sm font-bold text-slate-500 hover:text-[#0F3854]"
          >
            Daftar Pesanan
          </Link>
        </div>
        <button
          type="button"
          onClick={() => void loadRecap()}
          disabled={isLoading}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-[#0F3854] shadow-sm transition hover:border-[#E5B869] disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Segarkan
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] text-[#b86645]">
              <ClipboardList className="h-4 w-4" />
              Purchase List
            </p>
            <h1 className="mt-1.5 text-2xl font-extrabold text-[#0F3854] sm:text-3xl">
              Rekap Belanja Supplier
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Agregasi total kuantitas item dari pesanan yang sudah lunas (
              <code>payment_status = paid</code>).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyList()}
              disabled={filteredRows.length === 0}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-[#0F3854] transition hover:border-[#3c8aba] hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  Tersalin!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  Salin Daftar Belanja
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRows.length === 0}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#0F3854] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#174e70] disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {STATUS_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setStatusFilter(item.value)}
                className={`rounded-lg border px-3.5 py-2 text-xs font-bold transition ${
                  statusFilter === item.value
                    ? "border-[#0F3854] bg-[#0F3854] text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:border-[#3c8aba] hover:text-[#0F3854]"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 sm:w-72">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari produk, SKU, atau order..."
              className="w-full bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-3 text-xs font-bold text-slate-600">
          <span className="rounded-full bg-slate-100 px-3 py-1">
            Total SKU / Varian: {filteredRows.length}
          </span>
          <span className="rounded-full bg-sky-50 px-3 py-1 text-[#0F3854]">
            Total Kuantitas: {totalUnits} pcs
          </span>
        </div>

        {loadError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
          >
            {loadError}
          </div>
        )}

        {isLoading ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm font-semibold text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" /> Memuat rekap belanja...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Belum ada item lunas yang perlu dibelanjakan untuk filter ini.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                  <th className="py-3 pr-3 font-bold">Produk &amp; Varian</th>
                  <th className="px-3 py-3 font-bold">SKU</th>
                  <th className="px-3 py-3 text-right font-bold">Total Qty</th>
                  <th className="px-3 py-3 text-right font-bold">Order</th>
                  <th className="py-3 pl-3 font-bold">Nomor Pesanan</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row, idx) => {
                  const optionsText = formatOptionsSnapshot(
                    row.variant_options_snapshot,
                  );
                  return (
                    <tr
                      key={`${row.variant_sku_snapshot ?? row.product_title}-${idx}`}
                      className="border-b border-slate-100 last:border-0"
                    >
                      <td className="py-3.5 pr-3">
                        <p className="font-bold text-slate-800">
                          {row.product_title}
                        </p>
                        {row.variant_label_snapshot &&
                          row.variant_label_snapshot !== "Default" && (
                            <p className="mt-0.5 text-xs font-semibold text-slate-600">
                              {row.variant_label_snapshot}
                            </p>
                          )}
                        {optionsText && (
                          <p className="mt-0.5 text-xs text-slate-500">
                            {optionsText}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3.5 font-mono text-xs text-slate-600">
                        {row.variant_sku_snapshot || "-"}
                      </td>
                      <td className="px-3 py-3.5 text-right text-base font-extrabold text-[#0F3854]">
                        {row.total_quantity}
                      </td>
                      <td className="px-3 py-3.5 text-right font-semibold text-slate-600">
                        {row.order_count}
                      </td>
                      <td className="py-3.5 pl-3 text-xs text-slate-600">
                        <div className="flex flex-wrap gap-1">
                          {row.order_numbers.map((orderNum) => (
                            <span
                              key={orderNum}
                              className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                            >
                              {orderNum}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
