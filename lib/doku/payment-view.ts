export type PaymentDetails = {
  orderPaymentStatus: string;
  paymentStatus: string;
  paymentSessionState: string | null;
  paymentExpiresAt: string | null;
  paymentUrl: string | null;
  paymentScheme?: "full" | "dp";
  paymentStage?: "full" | "dp" | "final";
  shippingFee?: number;
  totalPrice?: number;
  dpAmount?: number | null;
  paidAmount?: number;
  remainingAmount?: number;
  settlementOpenedAt?: string | null;
};

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseDokuPaymentDetails(value: unknown): PaymentDetails | null {
  if (!isUnknownRecord(value)) return null;
  const {
    orderPaymentStatus,
    paymentStatus,
    paymentSessionState,
    paymentExpiresAt,
    paymentUrl,
    paymentScheme,
    paymentStage,
    shippingFee,
    totalPrice,
    dpAmount,
    paidAmount,
    remainingAmount,
    settlementOpenedAt,
  } = value;
  if (
    typeof orderPaymentStatus !== "string" ||
    typeof paymentStatus !== "string" ||
    (typeof paymentSessionState !== "string" &&
      paymentSessionState !== null) ||
    (typeof paymentExpiresAt !== "string" && paymentExpiresAt !== null) ||
    (typeof paymentUrl !== "string" && paymentUrl !== null)
  ) {
    return null;
  }

  const parsed: PaymentDetails = {
    orderPaymentStatus,
    paymentStatus,
    paymentSessionState:
      typeof paymentSessionState === "string" ? paymentSessionState : null,
    paymentExpiresAt:
      typeof paymentExpiresAt === "string" ? paymentExpiresAt : null,
    paymentUrl: typeof paymentUrl === "string" ? paymentUrl : null,
  };

  if (paymentScheme === "full" || paymentScheme === "dp") {
    parsed.paymentScheme = paymentScheme;
  }
  if (
    paymentStage === "full" ||
    paymentStage === "dp" ||
    paymentStage === "final"
  ) {
    parsed.paymentStage = paymentStage;
  }
  if (typeof shippingFee === "number") {
    parsed.shippingFee = shippingFee;
  }
  if (typeof totalPrice === "number") {
    parsed.totalPrice = totalPrice;
  }
  if (typeof dpAmount === "number" || dpAmount === null) {
    parsed.dpAmount = typeof dpAmount === "number" ? dpAmount : null;
  }
  if (typeof paidAmount === "number") {
    parsed.paidAmount = paidAmount;
  }
  if (typeof remainingAmount === "number") {
    parsed.remainingAmount = remainingAmount;
  }
  if (typeof settlementOpenedAt === "string" || settlementOpenedAt === null) {
    parsed.settlementOpenedAt =
      typeof settlementOpenedAt === "string" ? settlementOpenedAt : null;
  }

  return parsed;
}

export function resolveDisplayedPaymentStatus(
  orderStatus: string,
  paymentDetails: PaymentDetails | null,
) {
  return paymentDetails?.orderPaymentStatus ?? orderStatus;
}
