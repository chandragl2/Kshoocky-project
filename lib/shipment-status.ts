export const SHIPMENT_STATUS_OPTIONS = [
  { value: "SEOUL_WH", label: "Seoul Warehouse" },
  { value: "IN_TRANSIT", label: "Dalam Perjalanan" },
  { value: "CUSTOMS", label: "Bea Cukai" },
  { value: "JAKARTA_WH", label: "Gudang Jakarta" },
  { value: "DELIVERED", label: "Diterima" },
] as const;

export type ShipmentStatus =
  (typeof SHIPMENT_STATUS_OPTIONS)[number]["value"];

export function nextShipmentStatusOptions(currentStatus: string) {
  const currentIndex = SHIPMENT_STATUS_OPTIONS.findIndex(
    ({ value }) => value === currentStatus,
  );

  return currentIndex < 0
    ? []
    : SHIPMENT_STATUS_OPTIONS.slice(currentIndex + 1);
}

export function shipmentStatusLabel(status: string) {
  return (
    SHIPMENT_STATUS_OPTIONS.find((option) => option.value === status)?.label ??
    status
  );
}

export function buildCourierTrackingUrl(
  courier: string | null | undefined,
  trackingNumber: string,
) {
  const normalized = (courier ?? "").trim().toLowerCase();

  if (normalized.includes("jne")) {
    return "https://www.jne.co.id/tracking-package";
  }
  if (normalized.includes("j&t") || normalized.includes("jnt")) {
    return "https://www.jet.co.id/track";
  }
  if (normalized.includes("sicepat")) {
    return "https://www.sicepat.com/checkAwb";
  }
  if (normalized.includes("anteraja")) {
    return "https://anteraja.id/tracking";
  }
  if (normalized.includes("paxel")) {
    return "https://paxel.co/id/track-shipments";
  }
  if (
    normalized.includes("gosend") ||
    normalized.includes("go-send") ||
    normalized.includes("gojek")
  ) {
    return "https://www.gojek.com/id-id/gosend";
  }
  if (
    normalized.includes("grabexpress") ||
    normalized.includes("grab express") ||
    normalized.includes("grab")
  ) {
    return "https://www.grab.com/id/express/";
  }

  const query = [
    "cek resi",
    courier?.trim() ?? "",
    trackingNumber.trim(),
  ]
    .filter(Boolean)
    .join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(query)}`;
}
