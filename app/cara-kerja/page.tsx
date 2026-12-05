import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  PackageCheck,
  Search,
  Truck,
} from "lucide-react";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";

const PO_STEPS = [
  {
    step: "01",
    icon: Search,
    title: "Pilih Produk Pre-Order",
    desc: "Cari item berlabel PRE ORDER di halaman Katalog atau Event Pre-Order, pilih varian yang diinginkan, lalu masukkan ke keranjang.",
  },
  {
    step: "02",
    icon: CreditCard,
    title: "Checkout & Bayar DP (atau Full)",
    desc: "Saat checkout, pilih Down Payment (DP) bila tersedia untuk langsung membayar DP tahap 1 via DOKU. Jika memilih Full Payment, tunggu admin menginput ongkir lokal sebelum membayar.",
  },
  {
    step: "03",
    icon: PackageCheck,
    title: "Proses Belanja Korea & Tiba di Indonesia",
    desc: "Admin membelanjakan pesanan di Korea dan mengirimkannya ke gudang Indonesia. Status pesanan dapat dipantau dari halaman Detail Pesanan.",
  },
  {
    step: "04",
    icon: Truck,
    title: "Pelunasan + Ongkir Lokal & Pengiriman",
    desc: "Saat barang siap dikirim, admin menginput ongkos kirim lokal dan membuka tagihan pelunasan. Setelah lunas via DOKU, admin menginput kurir & nomor resi yang bisa langsung kamu salin dan lacak.",
  },
];

const READY_STEPS = [
  {
    step: "01",
    title: "Pilih Produk Ready Stock",
    desc: "Pilih produk berlabel READY STOCK di katalog dan lanjutkan checkout dengan skema Full Payment.",
  },
  {
    step: "02",
    title: "Admin Input Ongkos Kirim Lokal",
    desc: "Setelah pesanan dibuat, admin menghitung ongkos kirim lokal sesuai alamat pengirimanmu dan membuka tagihan pembayaran.",
  },
  {
    step: "03",
    title: "Bayar via DOKU & Paket Dikirim",
    desc: "Klik tombol Lanjutkan Pembayaran di halaman detail pesanan. Setelah pembayaran terverifikasi DOKU, paket segera dikemas dan resi diinput admin.",
  },
];

export default function CaraKerjaPage() {
  return (
    <>
      <Navbar />
      <main className="bg-[#fffaf5] text-[#172036]">
        <section className="bg-[#0F3854] px-5 py-16 text-white sm:py-20 lg:px-8">
          <div className="mx-auto max-w-[1180px]">
            <p className="text-xs font-extrabold uppercase tracking-[0.26em] text-[#E5B869]">
              PANDUAN BELANJA
            </p>
            <h1 className="mt-3 max-w-3xl text-3xl font-extrabold leading-tight sm:text-5xl">
              Cara Kerja Pemesanan di KSHOOCKY
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-white/80 sm:text-base">
              Alur pemesanan yang jelas untuk produk Pre-Order (DP &amp;
              Pelunasan) maupun Ready Stock (Full Payment) dengan pembayaran
              terverifikasi DOKU.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-[1180px] px-5 py-16 lg:px-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-amber-800">
              Alur Pre-Order (PO)
            </span>
            <h2 className="text-2xl font-extrabold text-[#0F3854]">
              Pemesanan Barang Pre-Order Korea
            </h2>
          </div>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {PO_STEPS.map(({ step, icon: Icon, title, desc }) => (
              <article
                key={step}
                className="rounded-2xl border border-[#eadfd3] bg-white p-6 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F3854] text-[#E5B869]">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="text-xs font-extrabold tracking-[0.2em] text-[#b86645]">
                    {step}
                  </span>
                </div>
                <h3 className="mt-5 text-base font-extrabold text-[#0F3854]">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{desc}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="border-y border-[#eadfd3] bg-[#f5eee5] px-5 py-16 lg:px-8">
          <div className="mx-auto max-w-[1180px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-emerald-300 bg-emerald-100 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                Alur Ready Stock
              </span>
              <h2 className="text-2xl font-extrabold text-[#0F3854]">
                Pemesanan Barang Ready Stock Indonesia
              </h2>
            </div>
            <div className="mt-8 grid gap-5 md:grid-cols-3">
              {READY_STEPS.map(({ step, title, desc }) => (
                <article
                  key={step}
                  className="rounded-2xl border border-[#eadfd3] bg-white p-6 shadow-sm"
                >
                  <div className="flex items-center gap-2 text-emerald-700">
                    <CheckCircle2 className="h-5 w-5" />
                    <span className="text-xs font-extrabold tracking-[0.2em]">
                      LANGKAH {step}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-extrabold text-[#0F3854]">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {desc}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1180px] px-5 py-14 text-center lg:px-8">
          <h2 className="text-2xl font-extrabold text-[#0F3854]">
            Siap Mulai Belanja?
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
            Jelajahi koleksi Pre-Order dan Ready Stock terbaru atau baca FAQ
            jika masih ada pertanyaan.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link
              href="/catalog"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0F3854] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#174e70]"
            >
              Buka Katalog <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/faq"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#eadfd3] bg-white px-5 py-2.5 text-sm font-bold text-[#0F3854] transition hover:border-[#0F3854]"
            >
              Baca FAQ
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
