import Link from "next/link";
import Image from "next/image";
import { SITE_CONTACT } from "@/lib/site-config";

export default function Footer() {
  return (
    <footer className="bg-[#FFF9F2] text-[#1F1F2B] py-12 px-8">
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8">
        <div className="col-span-1 md:col-span-1">
          <Image
            src="/logo.png"
            alt="KSHOOCKY Logo"
            width={140}
            height={40}
            className="h-10 w-auto object-contain mb-4"
          />
          <p className="text-[#1F1F2B]/70 text-sm mb-4">
            Jastip &amp; Forwarding Korea Terpercaya untuk K-POP &amp; Lifestyle.
          </p>
          <div className="flex gap-3">
            {SITE_CONTACT.socials.map((social) => (
              <a
                key={social.code}
                href={social.href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={social.label}
                className="w-8 h-8 rounded-full bg-[#F4A6B8]/20 text-[#C92A4B] text-xs font-bold flex items-center justify-center transition hover:bg-[#C92A4B] hover:text-white"
              >
                {social.code}
              </a>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-[#C92A4B] font-bold mb-4">Layanan</h3>
          <ul className="space-y-2 text-sm text-[#1F1F2B]/70">
            <li>
              <Link
                href="/layanan#jastip"
                className="hover:text-[#C92A4B] transition-colors"
              >
                Jastip Korea
              </Link>
            </li>
            <li>
              <Link
                href="/layanan#warehouse"
                className="hover:text-[#C92A4B] transition-colors"
              >
                Gudang/Warehouse Seoul
              </Link>
            </li>
            <li>
              <Link
                href="/layanan#forwarding"
                className="hover:text-[#C92A4B] transition-colors"
              >
                Forwarding Korea - ID
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-[#C92A4B] font-bold mb-4">Bantuan &amp; Dukungan</h3>
          <ul className="space-y-2 text-sm text-[#1F1F2B]/70">
            <li>
              <Link
                href="/cara-kerja"
                className="hover:text-[#C92A4B] transition-colors"
              >
                Cara Kerja
              </Link>
            </li>
            <li>
              <Link
                href="/terms"
                className="hover:text-[#C92A4B] transition-colors"
              >
                Syarat &amp; Ketentuan
              </Link>
            </li>
            <li>
              <Link
                href="/faq"
                className="hover:text-[#C92A4B] transition-colors"
              >
                FAQ &amp; Tanya Jawab
              </Link>
            </li>
            <li>
              <Link
                href="/privacy"
                className="hover:text-[#C92A4B] transition-colors"
              >
                Kebijakan Privasi
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-[#C92A4B] font-bold mb-4">Hubungi Kami</h3>
          <ul className="space-y-2 text-sm text-[#1F1F2B]/70">
            <li className="flex items-start gap-2">
              <span className="text-[#C92A4B]" aria-hidden="true">
                📍
              </span>
              <span>{SITE_CONTACT.location}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-[#F4A6B8]" aria-hidden="true">
                ✉️
              </span>
              <a
                href={`mailto:${SITE_CONTACT.email}`}
                className="hover:text-[#C92A4B] transition-colors"
              >
                {SITE_CONTACT.email}
              </a>
            </li>
            <li className="flex items-start gap-2">
              <span className="text-[#C92A4B]" aria-hidden="true">
                📱
              </span>
              <a
                href={SITE_CONTACT.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#C92A4B] transition-colors"
              >
                {SITE_CONTACT.whatsappDisplay}
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="max-w-7xl mx-auto mt-12 pt-8 border-t border-[#1F1F2B]/10 flex flex-col md:flex-row justify-between items-center text-sm text-[#1F1F2B]/60">
        <p>© 2026 KSHOOCKY. All rights reserved.</p>
        <div className="flex gap-4 mt-4 md:mt-0">
          <Link
            href="/terms"
            className="hover:text-[#C92A4B] transition-colors"
          >
            Syarat &amp; Ketentuan
          </Link>
          <Link
            href="/privacy"
            className="hover:text-[#C92A4B] transition-colors"
          >
            Kebijakan Privasi
          </Link>
        </div>
      </div>
    </footer>
  );
}
