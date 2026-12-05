import Link from "next/link";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { SITE_CONTACT } from "@/lib/site-config";

const PRIVACY_SECTIONS = [
  {
    title: "1. Data yang Kami Kumpulkan",
    items: [
      "Informasi akun: nama lengkap, alamat email, dan nomor WhatsApp yang kamu daftarkan.",
      "Informasi pengiriman: nama penerima, nomor telepon penerima, alamat lengkap, kota, provinsi, dan kode pos yang tersimpan pada Buku Alamat dan snapshot pesanan.",
      "Informasi transaksi: nomor pesanan, daftar produk/varian, status pembayaran, nominal DP/pelunasan, serta referensi transaksi dari DOKU Checkout (KSHOOCKY tidak menyimpan nomor kartu kredit atau PIN e-wallet pelanggan).",
    ],
  },
  {
    title: "2. Penggunaan Data",
    items: [
      "Memproses pemesanan Pre-Order dan Ready Stock, menghitung ongkos kirim lokal, serta menerbitkan sesi pembayaran melalui DOKU Checkout.",
      "Menghubungi pelanggan terkait pembaruan status pesanan, pembukaan tagihan pelunasan, dan pengiriman nomor resi.",
      "Menjaga keamanan akun, mencegah penyalahgunaan transaksi, dan melakukan rekonsiliasi status pembayaran.",
    ],
  },
  {
    title: "3. Pembagian Data dengan Pihak Ketiga Terkait",
    items: [
      "Data transaksi yang diperlukan dibagikan secara terbatas kepada penyedia payment gateway resmi (DOKU) untuk pemrosesan dan verifikasi pembayaran.",
      "Data alamat dan kontak penerima dibagikan kepada jasa ekspedisi/kurir lokal yang digunakan untuk mengirimkan paket pesanan kamu.",
      "KSHOOCKY tidak pernah menjual atau menyewakan data pribadi pelanggan kepada pihak ketiga untuk kepentingan pemasaran.",
    ],
  },
  {
    title: "4. Penyimpanan, Keamanan & Hak Pelanggan",
    items: [
      "Data akun dan pesanan disimpan di infrastruktur database terkelola dengan kebijakan akses berbasis hak akses (Row Level Security) sehingga setiap pelanggan hanya dapat mengakses data miliknya sendiri.",
      "Kamu dapat memperbarui profil dan buku alamat kapan saja melalui menu dashboard akun, atau menghubungi tim kami untuk pertanyaan terkait data pribadimu.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <>
      <Navbar />
      <main className="bg-[#fffaf5] text-[#172036]">
        <section className="bg-[#0F3854] px-5 py-16 text-white sm:py-20 lg:px-8">
          <div className="mx-auto max-w-[920px]">
            <p className="text-xs font-extrabold uppercase tracking-[0.26em] text-[#E5B869]">
              PRIVASI &amp; KEAMANAN DATA
            </p>
            <h1 className="mt-3 text-3xl font-extrabold leading-tight sm:text-5xl">
              Kebijakan Privasi
            </h1>
            <p className="mt-4 text-sm text-white/75">
              Terakhir diperbarui: 2026 · Komitmen KSHOOCKY dalam melindungi
              data akun, alamat, dan transaksi pelanggan.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-[920px] px-5 py-14 lg:px-8">
          <div className="space-y-6">
            {PRIVACY_SECTIONS.map((section) => (
              <article
                key={section.title}
                className="rounded-2xl border border-[#eadfd3] bg-white p-6 shadow-sm sm:p-7"
              >
                <h2 className="text-lg font-extrabold text-[#0F3854]">
                  {section.title}
                </h2>
                <ul className="mt-3 space-y-2.5 text-sm leading-7 text-slate-600">
                  {section.items.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#eadfd3] bg-[#f5eee5] p-6 text-sm text-slate-600">
            <p>
              Pertanyaan terkait privasi data dapat dikirim ke{" "}
              <a
                href={`mailto:${SITE_CONTACT.email}`}
                className="font-bold text-[#0F3854] underline"
              >
                {SITE_CONTACT.email}
              </a>{" "}
              atau WhatsApp{" "}
              <a
                href={SITE_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[#0F3854] underline"
              >
                {SITE_CONTACT.whatsappDisplay}
              </a>
              .
            </p>
            <Link
              href="/terms"
              className="font-bold text-[#0F3854] hover:text-[#b86645]"
            >
              Baca Syarat &amp; Ketentuan →
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
