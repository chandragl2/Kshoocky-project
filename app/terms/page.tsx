import Link from "next/link";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { SITE_CONTACT } from "@/lib/site-config";

const SECTIONS = [
  {
    title: "1. Ketentuan Umum",
    items: [
      "Dengan mendaftar akun dan melakukan pemesanan di website KSHOOCKY, pelanggan menyetujui seluruh Syarat & Ketentuan yang berlaku.",
      "Pelanggan wajib mengisi data akun, nomor WhatsApp aktif, dan alamat pengiriman secara benar untuk kelancaran konfirmasi pelunasan dan pengiriman paket.",
    ],
  },
  {
    title: "2. Pemesanan Pre-Order (PO) & Ready Stock",
    items: [
      "Produk Pre-Order (PO) dibelanjakan dari toko resmi Korea Selatan sesuai jadwal rilis dan batch pengiriman internasional. Estimasi kedatangan dapat menyesuaikan jadwal rilis supplier dan proses bea cukai.",
      "Produk Pre-Order yang memiliki harga DP dapat dibayar dalam dua tahap: Down Payment (DP) di awal dan Pelunasan saat barang siap dikirim dari Indonesia.",
      "Produk Ready Stock wajib dibayar dengan skema Full Payment (opsi DP tidak tersedia).",
    ],
  },
  {
    title: "3. Ongkos Kirim Lokal & Pembayaran via DOKU",
    items: [
      "Untuk pesanan Full Payment (Ready Stock maupun Pre-Order Full), ongkos kirim lokal dihitung dan diinput oleh admin sebelum tombol pembayaran DOKU dibuka.",
      "Untuk pesanan Pre-Order DP, ongkos kirim lokal diinput oleh admin saat barang tiba di Indonesia bersamaan dengan pembukaan tagihan pelunasan.",
      "Seluruh pembayaran diproses melalui DOKU Checkout. Pesanan yang telah dibuka pembayarannya namun tidak diselesaikan dalam batas waktu yang ditentukan dapat dibatalkan otomatis oleh sistem dan stok dikembalikan.",
    ],
  },
  {
    title: "4. Pembatalan & Pengembalian Dana",
    items: [
      "Pesanan Pre-Order yang DP-nya sudah dibayar dan masuk tahap pembelanjaan (processing) tidak dapat dibatalkan secara sepihak oleh pelanggan karena dana telah digunakan untuk pemesanan ke supplier Korea.",
      "Apabila stok dari supplier resmi Korea kosong atau terjadi kendala pemenuhan dari pihak KSHOOCKY, admin akan menghubungi pelanggan melalui WhatsApp untuk proses pengembalian dana.",
    ],
  },
  {
    title: "5. Pengiriman & Nomor Resi",
    items: [
      "Paket hanya akan dikirim ke alamat pelanggan setelah status pembayaran lunas 100% (paid).",
      "Setelah paket diserahkan ke kurir lokal, admin akan menginput nama kurir dan nomor resi pada halaman Detail Pesanan. Kerusakan kemasan luar akibat proses pengiriman ekspedisi di luar kendali KSHOOCKY akan dibantu klaim sesuai ketentuan kurir terkait (disarankan menyertakan video unboxing tanpa jeda).",
    ],
  },
];

export default function TermsPage() {
  return (
    <>
      <Navbar />
      <main className="bg-[#fffaf5] text-[#172036]">
        <section className="bg-[#0F3854] px-5 py-16 text-white sm:py-20 lg:px-8">
          <div className="mx-auto max-w-[920px]">
            <p className="text-xs font-extrabold uppercase tracking-[0.26em] text-[#E5B869]">
              LEGAL KSHOOCKY
            </p>
            <h1 className="mt-3 text-3xl font-extrabold leading-tight sm:text-5xl">
              Syarat &amp; Ketentuan
            </h1>
            <p className="mt-4 text-sm text-white/75">
              Terakhir diperbarui: 2026 · Berlaku untuk seluruh layanan Jastip,
              Pre-Order, Ready Stock, dan Forwarding KSHOOCKY.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-[920px] px-5 py-14 lg:px-8">
          <div className="space-y-6">
            {SECTIONS.map((section) => (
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
              Ada pertanyaan mengenai Syarat &amp; Ketentuan? Hubungi kami di{" "}
              <a
                href={`mailto:${SITE_CONTACT.email}`}
                className="font-bold text-[#0F3854] underline"
              >
                {SITE_CONTACT.email}
              </a>
              .
            </p>
            <Link
              href="/privacy"
              className="font-bold text-[#0F3854] hover:text-[#b86645]"
            >
              Baca Kebijakan Privasi →
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
