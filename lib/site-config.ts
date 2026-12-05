const DEFAULT_ADMIN_WHATSAPP = "6282161756566";
const DEFAULT_CONTACT_EMAIL = "hello@kshoocky.id";

export function getAdminWhatsAppNumber() {
  const raw =
    process.env.NEXT_PUBLIC_ADMIN_WHATSAPP?.trim() || DEFAULT_ADMIN_WHATSAPP;
  return raw.replace(/[^\d]/g, "") || DEFAULT_ADMIN_WHATSAPP;
}

export function formatWhatsAppDisplay(phone = getAdminWhatsAppNumber()) {
  if (phone.startsWith("62") && phone.length >= 11) {
    const local = phone.slice(2);
    return `+62 ${local.slice(0, 3)}-${local.slice(3, 7)}-${local.slice(7)}`;
  }
  return `+${phone}`;
}

export function buildWhatsAppUrl(message?: string) {
  const phone = getAdminWhatsAppNumber();
  if (!message?.trim()) {
    return `https://wa.me/${phone}`;
  }
  return `https://wa.me/${phone}?text=${encodeURIComponent(message.trim())}`;
}

export const SITE_CONTACT = {
  location: "Seoul, Korea Selatan & Bandung, Indonesia",
  email: process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || DEFAULT_CONTACT_EMAIL,
  whatsappNumber: getAdminWhatsAppNumber(),
  whatsappDisplay: formatWhatsAppDisplay(getAdminWhatsAppNumber()),
  whatsappUrl: buildWhatsAppUrl(
    "Halo Admin Kshoocky, saya ingin bertanya mengenai layanan Kshoocky.",
  ),
  socials: [
    {
      code: "IG",
      label: "Instagram KSHOOCKY",
      href:
        process.env.NEXT_PUBLIC_SOCIAL_INSTAGRAM?.trim() ||
        "https://www.instagram.com/kshoocky",
    },
    {
      code: "TW",
      label: "X (Twitter) KSHOOCKY",
      href:
        process.env.NEXT_PUBLIC_SOCIAL_TWITTER?.trim() ||
        "https://x.com/kshoocky",
    },
    {
      code: "TT",
      label: "TikTok KSHOOCKY",
      href:
        process.env.NEXT_PUBLIC_SOCIAL_TIKTOK?.trim() ||
        "https://www.tiktok.com/@kshoocky",
    },
  ],
} as const;
