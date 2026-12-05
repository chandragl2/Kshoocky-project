import Link from "next/link";
import {
  ArrowRight,
  Building2,
  Disc3,
  MessageCircle,
  Plane,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  Ticket,
} from "lucide-react";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { SITE_CONTACT } from "@/lib/site-config";

const JASTIP_CATEGORIES = [
  {
    icon: Disc3,
    title: "K-Pop Album",
    desc: "Album resmi lengkap dengan POB & benefit, 100% original dan terhitung di chart resmi Korea.",
  },
  {
    icon: ShoppingBag,
    title: "Official Merch",
    desc: "Lightstick, photocard, season's greetings, hingga merchandise kolaborasi resmi dari Weverse, Ktown4u, SMTOWN, dan YG SELECT.",
  },
  {
    icon: Shirt,
    title: "Fashion & Skincare Korea",
    desc: "Titip beli outfit, skincare, dan makeup populer Korea dengan harga transparan.",
  },
  {
    icon: Ticket,
    title: "Ticketing Service",
    desc: "Bantuan pemesanan tiket konser dan event Korea tanpa ribet.",
  },
];

export default function LayananPage() {
  return (
    <>
      <Navbar />
      <main className="bg-[#fffaf5] text-[#172036]">
        <section className="bg-[#0F3854] px-5 py-16 text-white sm:py-20 lg:px-8">
          <div className="mx-auto max-w-[1180px]">
            <p className="text-xs font-extrabold uppercase tracking-[0.26em] text-[#E5B869]">
              LAYANAN KSHOOCKY
            </p>
            <h1 className="mt-3 max-w-3xl text-3xl font-extrabold leading-tight sm:text-5xl">
              All-in-One Jastip &amp; Forwarding Korea untuk Fans Indonesia.
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-white/80 sm:text-base">
              Mulai dari pemesanan Pre-Order (bisa DP &amp; Pelunasan), Ready
              Stock Indonesia, penerimaan paket di Seoul Warehouse, hingga
              pengiriman ke alamat rumah kamu.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/preorder"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#E5B869] px-5 py-2.5 text-sm font-extrabold text-[#0B1320] transition hover:bg-[#f1cf8d]"
              >
                Lihat Event Pre-Order <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/catalog"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-white/20"
              >
                Jelajahi Katalog
              </Link>
            </div>
          </div>
        </section>

        <section
          id="jastip"
          className="scroll-mt-24 mx-auto max-w-[1180px] px-5 py-16 lg:px-8"
        >
          <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#b86645]">
            01 / JASTIP KOREA
          </p>
          <h2 className="mt-2 text-2xl font-extrabold text-[#0F3854] sm:text-3xl">
            Jastip Korea (Pre-Order &amp; Ready Stock)
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600 sm:text-base">
            Pesan item favoritmu langsung lewat katalog website KSHOOCKY. Produk{" "}
            <strong className="text-amber-800">Pre-Order (PO)</strong> mendukung
            opsi <strong>Down Payment (DP)</strong> di awal dan pelunasan saat
            barang tiba di Indonesia, sedangkan produk{" "}
            <strong className="text-emerald-800">Ready Stock</strong> langsung
            diproses melalui Full Payment setelah admin menginput ongkir lokal.
          </p>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {JASTIP_CATEGORIES.map(({ icon: Icon, title, desc }) => (
              <article
                key={title}
                className="rounded-2xl border border-[#eadfd3] bg-white p-6 shadow-sm"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F3854] text-[#E5B869]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-5 text-base font-extrabold text-[#0F3854]">
                  {title}
                </h3>
                <p className="mt-2 text-sm leading-6 text-slate-600">{desc}</p>
              </article>
            ))}
          </div>
        </section>

        <section
          id="warehouse"
          className="scroll-mt-24 border-y border-[#eadfd3] bg-[#f5eee5] px-5 py-16 lg:px-8"
        >
          <div className="mx-auto grid max-w-[1180px] gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#b86645]">
                02 / SEOUL WAREHOUSE
              </p>
              <h2 className="mt-2 text-2xl font-extrabold text-[#0F3854] sm:text-3xl">
                Gudang / Warehouse Seoul
              </h2>
              <p className="mt-3 text-sm leading-7 text-slate-600 sm:text-base">
                Seluruh belanjaan Pre-Order dari toko resmi Korea dikumpulkan
                terlebih dahulu di gudang kami di Seoul untuk pengecekan kondisi
                kemasan, konsolidasi pengiriman, dan pengamanan packing sebelum
                diterbangkan ke Indonesia.
              </p>
            </div>
            <div className="rounded-2xl border border-[#eadfd3] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F3854] text-[#E5B869]">
                  <Building2 className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F3854]">
                    Alur Penanganan di Seoul Warehouse
                  </h3>
                  <p className="text-xs text-slate-500">
                    Seoul, Korea Selatan → Gudang Indonesia
                  </p>
                </div>
              </div>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
                <li>
                  • Penerimaan &amp; verifikasi pesanan dari store resmi Korea.
                </li>
                <li>
                  • Pengemasan pelindung tambahan untuk album, lightstick, dan
                  merchandise sensitif.
                </li>
                <li>
                  • Konsolidasi batch pengiriman internasional agar biaya kirim
                  tetap efisien.
                </li>
              </ul>
            </div>
          </div>
        </section>

        <section
          id="forwarding"
          className="scroll-mt-24 mx-auto max-w-[1180px] px-5 py-16 lg:px-8"
        >
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#b86645]">
                03 / FORWARDING KOREA - ID
              </p>
              <h2 className="mt-2 text-2xl font-extrabold text-[#0F3854] sm:text-3xl">
                Forwarding Korea – Indonesia &amp; Kurir Lokal
              </h2>
              <p className="mt-3 text-sm leading-7 text-slate-600 sm:text-base">
                Setelah barang tiba di gudang Indonesia (Bandung/Jakarta), admin
                akan menghitung ongkos kirim lokal sesuai alamat tujuan kamu dan
                membuka tagihan pelunasan via DOKU. Setelah lunas, paket dikirim
                via kurir lokal (JNE, J&amp;T Express, SiCepat, AnterAja, Paxel,
                GoSend/GrabExpress) lengkap dengan nomor resi yang dapat disalin
                dan dilacak langsung dari halaman detail pesanan.
              </p>
            </div>
            <div className="rounded-2xl border border-[#eadfd3] bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F3854] text-[#E5B869]">
                  <Plane className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold text-[#0F3854]">
                    Transparan &amp; Terpantau
                  </h3>
                  <p className="text-xs text-slate-500">
                    Update status pesanan &amp; nomor resi langsung di akun kamu
                  </p>
                </div>
              </div>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-600">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Pembayaran aman melalui DOKU Checkout (otomatis terverifikasi
                    sistem).
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Nama kurir, nomor resi, dan tombol Lacak Paket tersedia di
                    menu Pesanan Saya.
                  </span>
                </li>
              </ul>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/cara-kerja"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#0F3854] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#174e70]"
                >
                  Pelajari Cara Kerja <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <a
                  href={SITE_CONTACT.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Tanya Admin via WhatsApp
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
