import Link from "next/link";
import { HelpCircle, MessageCircle } from "lucide-react";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import { SITE_CONTACT } from "@/lib/site-config";

const FAQ_ITEMS = [
  {
    q: "Apa perbedaan produk Pre-Order (PO) dan Ready Stock?",
    a: "Produk Pre-Order (PO) berlabel kuning/amber dipesan langsung dari Korea Selatan dan dapat dibayar menggunakan skema Down Payment (DP) + Pelunasan bila harga DP tersedia pada varian, atau Full Payment. Produk Ready Stock berlabel hijau sudah tersedia di Indonesia dan menggunakan skema Full Payment.",
  },
  {
    q: "Bagaimana cara kerja pembayaran Down Payment (DP) & Pelunasan?",
    a: "Saat checkout produk Pre-Order yang memiliki opsi DP, kamu cukup membayar nominal DP terlebih dahulu melalui DOKU Checkout. Setelah DP berhasil, status pesanan menjadi 'DP Lunas (Menunggu Pelunasan)'. Saat barang tiba di gudang Indonesia, admin akan menginput ongkos kirim lokal dan membuka tagihan pelunasan. Tombol 'Lunasi Sisa Pembayaran' akan otomatis muncul di halaman Detail Pesanan.",
  },
  {
    q: "Kenapa pesanan Full Payment saya menampilkan 'Menunggu Ongkir Admin'?",
    a: "Untuk pesanan Full Payment (baik Ready Stock maupun Pre-Order), admin menghitung ongkos kirim lokal sesuai alamat tujuan dan berat paket terlebih dahulu. Setelah admin menginput ongkir lokal dan membuka pembayaran, rincian ongkir, total tagihan, dan tombol 'Lanjutkan Pembayaran' via DOKU akan langsung aktif di halaman Detail Pesanan.",
  },
  {
    q: "Metode pembayaran apa yang digunakan di KSHOOCKY?",
    a: "Seluruh transaksi pembayaran DP, Pelunasan, maupun Full Payment diproses secara aman melalui DOKU Checkout (Virtual Account, QRIS, e-wallet, dan metode pembayaran lain yang didukung DOKU) dan terverifikasi otomatis oleh sistem.",
  },
  {
    q: "Bagaimana cara melacak paket setelah barang dikirim?",
    a: "Setelah pembayaran lunas 100% dan paket dikirim via kurir lokal (JNE, J&T Express, SiCepat, AnterAja, Paxel, GoSend, GrabExpress, atau kurir lainnya), admin akan menginput nama kurir dan nomor resi. Kamu bisa menyalin nomor resi dan menekan tombol 'Lacak Paket' langsung dari halaman Detail Pesanan.",
  },
  {
    q: "Bagaimana jika saya lupa membayar dalam batas waktu pembayaran DOKU?",
    a: "Sesi pembayaran DOKU memiliki batas waktu 60 menit. Jika pesanan DP awal atau pesanan Full Payment yang pembayarannya sudah dibuka melewati batas waktu tanpa pembayaran, pesanan akan kedaluwarsa otomatis dan stok varian akan dikembalikan ke katalog.",
  },
  {
    q: "Bagaimana cara menghubungi Admin KSHOOCKY jika ada kendala pesanan?",
    a: "Kamu dapat menekan tombol 'Tanya Admin via WhatsApp' langsung di halaman Detail Pesanan (pesan otomatis menyertakan nomor order) atau menghubungi WhatsApp dan email resmi kami.",
  },
];

export default function FaqPage() {
  return (
    <>
      <Navbar />
      <main className="bg-[#fffaf5] text-[#172036]">
        <section className="bg-[#0F3854] px-5 py-16 text-white sm:py-20 lg:px-8">
          <div className="mx-auto max-w-[960px]">
            <p className="text-xs font-extrabold uppercase tracking-[0.26em] text-[#E5B869]">
              BANTUAN &amp; DUKUNGAN
            </p>
            <h1 className="mt-3 text-3xl font-extrabold leading-tight sm:text-5xl">
              FAQ &amp; Tanya Jawab
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-white/80 sm:text-base">
              Jawaban atas pertanyaan yang paling sering diajukan seputar
              Pre-Order, Ready Stock, pembayaran DOKU, ongkos kirim lokal, dan
              pengiriman di KSHOOCKY.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-[960px] px-5 py-14 lg:px-8">
          <div className="space-y-4">
            {FAQ_ITEMS.map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border border-[#eadfd3] bg-white p-5 shadow-sm"
              >
                <summary className="flex cursor-pointer list-none items-start justify-between gap-4 text-sm font-extrabold text-[#0F3854] sm:text-base">
                  <span className="flex items-start gap-2.5">
                    <HelpCircle
                      className="mt-0.5 h-5 w-5 shrink-0 text-[#b86645]"
                      aria-hidden="true"
                    />
                    <span>{item.q}</span>
                  </span>
                  <span className="shrink-0 text-lg font-bold text-slate-400 transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-3 pl-7 text-sm leading-7 text-slate-600">
                  {item.a}
                </p>
              </details>
            ))}
          </div>

          <div className="mt-10 rounded-2xl border border-[#eadfd3] bg-[#f5eee5] p-6 text-center sm:p-8">
            <h2 className="text-lg font-extrabold text-[#0F3854]">
              Masih punya pertanyaan lain?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Tim Admin KSHOOCKY siap membantu kamu lewat WhatsApp atau email.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <a
                href={SITE_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#0F3854] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#174e70]"
              >
                <MessageCircle className="h-4 w-4" />
                Hubungi Admin via WhatsApp
              </a>
              <Link
                href="/cara-kerja"
                className="inline-flex min-h-10 items-center rounded-xl border border-[#eadfd3] bg-white px-5 py-2.5 text-sm font-bold text-[#0F3854] transition hover:border-[#0F3854]"
              >
                Lihat Cara Kerja
              </Link>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
