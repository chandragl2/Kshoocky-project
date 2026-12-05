"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wallet,
} from "lucide-react";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import ProductCard from "@/components/ProductCard";
import { usePreorderData } from "@/hooks/usePreorderData";

const emptyEventsError = "Data preorder gagal dimuat. Silakan coba lagi.";

function formatCloseDate(value: string | null | undefined) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function FilterSection({
  title,
  children,
  open = true,
}: {
  title: string;
  children: React.ReactNode;
  open?: boolean;
}) {
  const [expanded, setExpanded] = useState(open);
  return (
    <section className="border-b border-[#eee9e4] px-4 py-5">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between text-left text-sm font-semibold text-[#332d2a]"
      >
        {title}
        {expanded ? (
          <ChevronUp className="h-4 w-4" />
        ) : (
          <ChevronDown className="h-4 w-4" />
        )}
      </button>
      {expanded && <div className="mt-4 space-y-3">{children}</div>}
    </section>
  );
}

function Check({
  children,
  checked = false,
}: {
  children: React.ReactNode;
  checked?: boolean;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-3 text-[13px] ${checked ? "text-[#b86645]" : "text-[#584e48]"}`}
    >
      <span
        className={`flex h-4 w-4 items-center justify-center rounded-[3px] border ${checked ? "border-[#b86645] bg-[#b86645] text-white" : "border-[#d9b3a0]"}`}
      >
        {checked && "✓"}
      </span>
      {children}
    </label>
  );
}

export default function PreorderCatalog() {
  const { events, eventProducts, isLoading, loadError } = usePreorderData();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Semua");
  const [selectedEventId, setSelectedEventId] = useState("");
  useEffect(() => {
    if (
      events.length > 0 &&
      !events.some((event) => event.id === selectedEventId)
    ) {
      setSelectedEventId(events[0].id);
    }
  }, [events, selectedEventId]);

  const selectedEvent = events.find((event) => event.id === selectedEventId);
  const currentEventProducts = eventProducts.filter(
    (item) =>
      item.event_id === selectedEvent?.id &&
      item.product.po_status === "preorder",
  );
  const filteredProducts = useMemo(
    () =>
      currentEventProducts.filter(
        ({ product }) =>
          (category === "Semua" || product.category === category) &&
          product.title.toLowerCase().includes(query.toLowerCase()),
      ),
    [category, currentEventProducts, query],
  );
  const categories = Array.from(
    new Set(
      currentEventProducts
        .map(({ product }) => product.category)
        .filter((item): item is string => Boolean(item)),
    ),
  );

  return (
    <>
      <Navbar />
      <main className="bg-[#fffdfb] text-[#332d2a]">
        <section className="mx-auto max-w-[1320px] px-5 pt-5 lg:px-8 lg:pt-7">
          <div className="relative flex min-h-[250px] items-end overflow-hidden rounded-2xl bg-[#0F3854] px-6 py-8 shadow-[0_12px_32px_rgba(15,56,84,0.14)] sm:min-h-[320px] sm:px-10 sm:py-10 lg:px-14">
            {selectedEvent?.cover_image_url ? (
              <>
                <Image
                  src={selectedEvent.cover_image_url}
                  alt={selectedEvent.title}
                  fill
                  unoptimized
                  priority
                  className="object-cover object-center"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#0F3854]/92 via-[#0F3854]/65 to-[#0F3854]/10" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F3854]/70 via-transparent to-transparent" />
              </>
            ) : (
              <>
                <div className="absolute inset-0 bg-gradient-to-br from-[#0F3854] via-[#134466] to-[#1b5a85]" />
                <div className="absolute -right-10 -top-16 h-64 w-64 rounded-full border-[26px] border-[#f1b15d]/80 opacity-85" />
                <div className="absolute right-[22%] top-10 h-28 w-28 rounded-full bg-[#8bc5d4]/80 opacity-85" />
              </>
            )}
            <div className="relative z-10 max-w-2xl text-white">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5B869]/50 bg-[#0F3854]/75 px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#E5B869] backdrop-blur-sm">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                KSHOOCKY OFFICIAL SHOP
              </span>
              <h1 className="mt-3 text-3xl font-extrabold leading-tight tracking-tight drop-shadow-sm sm:text-5xl">
                {selectedEvent?.title ?? "Pre Order"}
              </h1>
              {(selectedEvent?.description || !events.length) && (
                <p className="mt-3 max-w-xl text-sm leading-6 text-white/90 sm:text-base">
                  {selectedEvent?.description ??
                    "Amankan album dan merchandise favoritmu sebelum kehabisan."}
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-amber-300/60 bg-amber-500 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-slate-950 shadow-sm">
                  Pre-Order
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold text-white backdrop-blur-sm">
                  <Wallet className="h-3.5 w-3.5 text-[#E5B869]" aria-hidden="true" />
                  Mendukung DP &amp; Pelunasan
                </span>
                {(() => {
                  const closeDate = formatCloseDate(selectedEvent?.ends_at);
                  return (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-bold text-white backdrop-blur-sm">
                      <CalendarClock
                        className="h-3.5 w-3.5 text-[#E5B869]"
                        aria-hidden="true"
                      />
                      Tutup PO: {closeDate ?? "Terbuka"}
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>
        </section>
        {events.length > 1 && (
          <nav
            aria-label="Pilih event preorder"
            className="mx-auto flex max-w-[1320px] flex-wrap gap-2 px-5 pt-4 lg:px-8"
          >
            {events.map((event) => (
              <button
                key={event.id}
                type="button"
                onClick={() => {
                  setSelectedEventId(event.id);
                  setCategory("Semua");
                }}
                className={`rounded-[3px] border px-3 py-2 text-xs font-semibold transition-colors ${selectedEvent?.id === event.id ? "border-[#0F3854] bg-[#0F3854] text-white" : "border-[#e5ded8] bg-white text-[#584e48] hover:border-[#0F3854]"}`}
              >
                {event.title}
              </button>
            ))}
          </nav>
        )}
        <div className="mx-auto flex max-w-[1320px] gap-5 px-5 pb-16 pt-4 lg:px-8">
          <aside className="hidden w-[235px] shrink-0 rounded-[3px] border border-[#e5ded8] bg-white lg:block">
            <div className="border-b border-[#eee9e4] p-3">
              <label className="flex items-center gap-2 rounded-[3px] border border-[#e5ded8] px-3 py-2.5">
                <Search className="h-4 w-4 text-[#7f756f]" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Cari produk"
                  className="w-full bg-transparent text-sm outline-none placeholder:text-[#a49a93]"
                />
              </label>
            </div>
            <FilterSection title="Kategori">
              <Check checked={category === "Semua"}>
                <button onClick={() => setCategory("Semua")}>
                  Semua Produk
                </button>
              </Check>
              {categories.map((item) => (
                <Check key={item} checked={category === item}>
                  <button
                    onClick={() =>
                      setCategory(
                        category === item ? "Semua" : (item ?? "Semua"),
                      )
                    }
                  >
                    {item}
                  </button>
                </Check>
              ))}
            </FilterSection>
            <FilterSection title="Tipe Produk">
              <Check>Semua Produk</Check>
              <Check>Produk Unggulan</Check>
            </FilterSection>
            <FilterSection title="Ketersediaan">
              <Check checked>Semua</Check>
              <Check>Ada Stok</Check>
            </FilterSection>
            <FilterSection title="Harga">
              <Check>Di bawah Rp 550,000</Check>
              <Check>Rp 550,000 - Rp 1,100,000</Check>
              <Check>Di atas Rp 1,100,000</Check>
            </FilterSection>
          </aside>
          <section className="min-w-0 flex-1">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-[#9b8e86]">
                  Koleksi pilihan
                </p>
                <h2 className="mt-1 text-2xl font-extrabold text-[#332d2a]">
                  Pre Order{" "}
                  <span className="font-sans text-sm font-normal text-[#9b8e86]">
                    ({filteredProducts.length} produk)
                  </span>
                </h2>
              </div>
              <button className="flex items-center gap-2 border border-[#e5ded8] bg-white px-3 py-2 text-xs font-medium text-[#584e48] lg:hidden">
                <SlidersHorizontal className="h-4 w-4" /> Filter
              </button>
              <label className="hidden items-center gap-2 border border-[#e5ded8] bg-white px-3 py-2 text-xs text-[#584e48] sm:flex">
                Urutkan:{" "}
                <select className="bg-transparent font-semibold outline-none">
                  <option>Unggulan</option>
                  <option>Terbaru</option>
                  <option>Harga terendah</option>
                </select>
              </label>
            </div>
            {isLoading ? (
              <p className="py-20 text-center text-sm text-[#8c817a]">
                Sementara memuat preorder...
              </p>
            ) : loadError ? (
              <p className="py-20 text-center text-sm text-red-700">
                {emptyEventsError}
              </p>
            ) : events.length === 0 ? (
              <p className="py-20 text-center text-sm text-[#8c817a]">
                Belum ada event preorder aktif.
              </p>
            ) : currentEventProducts.length === 0 ? (
              <p className="py-20 text-center text-sm text-[#8c817a]">
                Belum ada produk tersedia untuk event ini.
              </p>
            ) : filteredProducts.length > 0 ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 lg:gap-x-5">
                {filteredProducts.map((eventProduct) => (
                  <ProductCard
                    key={eventProduct.id}
                    product={eventProduct.product}
                    detailHref={`/catalog/${encodeURIComponent(eventProduct.product.slug)}`}
                    isPreorder
                  />
                ))}
              </div>
            ) : (
              <div className="py-20 text-center text-sm text-[#8c817a]">
                Produk tidak ditemukan.
              </div>
            )}
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
