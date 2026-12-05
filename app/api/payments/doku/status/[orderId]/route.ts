import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDokuCheckoutStatus } from "@/lib/doku/check-status";
import { validateDokuPaymentUrl } from "@/lib/doku/checkout";
import { getDokuCheckoutUrlHost, getDokuConfig } from "@/lib/doku/config";
import {
  logDokuPaymentStatusDiagnostic,
  type DokuPaymentStatusDiagnosticCategory,
  type DokuPaymentStatusDiagnosticReasonCode,
} from "@/lib/doku/diagnostics";
import {
  createAuthenticatedSupabaseClient,
  createServiceRoleSupabaseClient,
} from "@/lib/supabase/server";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

function classifyInquiryFailure(error: unknown): {
  reasonCode: DokuPaymentStatusDiagnosticReasonCode;
  httpStatus?: number;
} {
  const message = error instanceof Error ? error.message : "";
  const httpMatch = message.match(/\(HTTP (\d{3})\)/);
  if (httpMatch) {
    return {
      reasonCode: "gateway_http_error",
      httpStatus: Number(httpMatch[1]),
    };
  }
  const lower = message.toLowerCase();
  if (lower.includes("signature")) {
    return { reasonCode: "gateway_signature_invalid" };
  }
  if (lower.includes("does not match the invoice")) {
    return { reasonCode: "gateway_reference_mismatch" };
  }
  if (
    lower.includes("response is invalid") ||
    lower.includes("response is incomplete") ||
    lower.includes("response could not be read") ||
    lower.includes("transaction id is invalid")
  ) {
    return { reasonCode: "gateway_response_invalid" };
  }
  return { reasonCode: "gateway_request_failed" };
}

function statusLoadFailureResponse(
  correlationId: string,
  category: DokuPaymentStatusDiagnosticCategory,
  httpStatus = 503,
) {
  logDokuPaymentStatusDiagnostic({
    correlationId,
    stage: category,
    category,
    httpStatus,
  });
  return NextResponse.json(
    { error: "Status pembayaran belum dapat dimuat." },
    { status: httpStatus },
  );
}

export async function GET(
  request: NextRequest,
  context: { params: { orderId: string } },
) {
  const correlationId = randomUUID();

  try {
    const accessToken = request.headers.get("authorization")?.match(
      /^Bearer\s+(.+)$/i,
    )?.[1];
    if (!accessToken) {
      return NextResponse.json(
        { error: "Silakan masuk untuk melihat status pembayaran." },
        { status: 401 },
      );
    }

    const orderId = context.params.orderId;
    if (!uuidPattern.test(orderId)) {
      return NextResponse.json(
        { error: "Pesanan tidak ditemukan." },
        { status: 404 },
      );
    }

    let userSupabase;
    try {
      userSupabase = createAuthenticatedSupabaseClient(accessToken);
    } catch {
      return statusLoadFailureResponse(
        correlationId,
        "auth_client_init_failed",
      );
    }

    let serviceSupabase;
    try {
      serviceSupabase = createServiceRoleSupabaseClient();
    } catch {
      return statusLoadFailureResponse(
        correlationId,
        "service_client_init_failed",
      );
    }

    let checkoutUrlHost: string;
    try {
      checkoutUrlHost = getDokuCheckoutUrlHost();
    } catch {
      return statusLoadFailureResponse(correlationId, "doku_config_invalid");
    }

    const {
      data: { user },
      error: authError,
    } = await userSupabase.auth.getUser(accessToken);
    if (authError || !user) {
      logDokuPaymentStatusDiagnostic({
        correlationId,
        stage: "auth_verification_failed",
        category: "auth_verification_failed",
        httpStatus: 401,
      });
      return NextResponse.json(
        { error: "Silakan masuk untuk melihat status pembayaran." },
        { status: 401 },
      );
    }

    const { data: order, error: ownerError } = await serviceSupabase
      .from("orders")
      .select(
        "id, shipping_fee, total_price, payment_scheme, dp_amount, paid_amount, settlement_opened_at",
      )
      .eq("id", orderId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (ownerError) {
      return statusLoadFailureResponse(correlationId, "order_lookup_failed");
    }
    if (!order) {
      return NextResponse.json(
        { error: "Pesanan tidak ditemukan." },
        { status: 404 },
      );
    }

    let orderRecord = order;

    const { data: statuses, error: statusError } = await serviceSupabase.rpc(
      "doku_get_order_payment_status",
      { p_order_id: orderId },
    );
    if (statusError || !statuses?.[0]) {
      return statusLoadFailureResponse(
        correlationId,
        "payment_status_rpc_failed",
      );
    }

    let payment = statuses[0];

    const shouldAttemptInquiry =
      (payment.order_payment_status === "pending" ||
        payment.order_payment_status === "partially_paid") &&
      payment.payment_status === "pending";

    if (!shouldAttemptInquiry) {
      logDokuPaymentStatusDiagnostic({
        correlationId,
        stage: "inquiry_skipped",
        category: "inquiry_skipped",
        reasonCode: "not_pending",
        httpStatus: 200,
        orderPaymentStatus: payment.order_payment_status,
        paymentStatus: payment.payment_status,
        paymentSessionState: payment.payment_session_state ?? null,
      });
    } else {
      try {
        const config = getDokuConfig();
        const { data: latestPayment, error: latestPaymentError } =
          await serviceSupabase
            .from("payments")
            .select(
              "id, amount, gateway_invoice_number, gateway_request_id, gateway_transaction_id, payment_session_state",
            )
            .eq("order_id", orderId)
            .eq("payment_gateway", "doku")
            .eq("payment_status", "pending")
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (latestPaymentError) {
          logDokuPaymentStatusDiagnostic({
            correlationId,
            stage: "inquiry_skipped",
            category: "inquiry_skipped",
            reasonCode: "payment_lookup_failed",
            httpStatus: 200,
            orderPaymentStatus: payment.order_payment_status,
            paymentStatus: payment.payment_status,
            paymentSessionState: payment.payment_session_state ?? null,
            hasInvoiceNumber: false,
          });
        } else if (
          !latestPayment?.gateway_invoice_number ||
          !latestPayment.gateway_request_id
        ) {
          logDokuPaymentStatusDiagnostic({
            correlationId,
            stage: "inquiry_skipped",
            category: "inquiry_skipped",
            reasonCode: "missing_payment_reference",
            httpStatus: 200,
            orderPaymentStatus: payment.order_payment_status,
            paymentStatus: payment.payment_status,
            paymentSessionState:
              latestPayment?.payment_session_state ??
              payment.payment_session_state ??
              null,
            hasInvoiceNumber: Boolean(latestPayment?.gateway_invoice_number),
          });
        } else {
          const gatewayStatus = await getDokuCheckoutStatus({
            config,
            invoiceNumber: latestPayment.gateway_invoice_number,
          });
          const isPaid =
            gatewayStatus.transactionStatus === "SUCCESS" ||
            gatewayStatus.transactionStatus === "PAID" ||
            gatewayStatus.orderStatus === "SUCCESS" ||
            gatewayStatus.orderStatus === "PAID";
          const referenceMatches =
            gatewayStatus.invoiceNumber ===
              latestPayment.gateway_invoice_number &&
            gatewayStatus.amount === Number(latestPayment.amount) &&
            (gatewayStatus.originalRequestId === null ||
              gatewayStatus.originalRequestId ===
                latestPayment.gateway_request_id);

          if (isPaid && referenceMatches) {
            const { error: reconcileError } = await serviceSupabase.rpc(
              "doku_record_reconciliation",
              {
                p_payment_id: latestPayment.id,
                p_status: "SUCCESS",
                p_invoice_number: gatewayStatus.invoiceNumber,
                p_amount: gatewayStatus.amount,
                p_original_request_id:
                  gatewayStatus.originalRequestId ??
                  latestPayment.gateway_request_id,
                p_gateway_transaction_id: gatewayStatus.gatewayTransactionId,
              },
            );

            if (reconcileError) {
              logDokuPaymentStatusDiagnostic({
                correlationId,
                stage: "gateway_status_reconcile_failed",
                category: "gateway_status_reconcile_failed",
                reasonCode: "reconcile_rpc_error",
                httpStatus: 200,
                orderPaymentStatus: payment.order_payment_status,
                paymentStatus: payment.payment_status,
                paymentSessionState:
                  latestPayment.payment_session_state ??
                  payment.payment_session_state ??
                  null,
                hasInvoiceNumber: true,
                gatewayTransactionStatus: gatewayStatus.transactionStatus,
                gatewayOrderStatus: gatewayStatus.orderStatus,
                isPaid,
                referenceMatches,
                reconcileApplied: false,
              });
            } else {
              const { data: refreshedStatuses, error: refreshError } =
                await serviceSupabase.rpc("doku_get_order_payment_status", {
                  p_order_id: orderId,
                });
              if (!refreshError && refreshedStatuses?.[0]) {
                payment = refreshedStatuses[0];
              }
              const { data: refreshedOrder } = await serviceSupabase
                .from("orders")
                .select(
                  "id, shipping_fee, total_price, payment_scheme, dp_amount, paid_amount, settlement_opened_at",
                )
                .eq("id", orderId)
                .maybeSingle();
              if (refreshedOrder) {
                orderRecord = refreshedOrder;
              }
              logDokuPaymentStatusDiagnostic({
                correlationId,
                stage: "inquiry_executed",
                category: "inquiry_executed",
                reasonCode: "reconcile_succeeded",
                httpStatus: 200,
                orderPaymentStatus: payment.order_payment_status,
                paymentStatus: payment.payment_status,
                paymentSessionState: payment.payment_session_state ?? null,
                hasInvoiceNumber: true,
                gatewayTransactionStatus: gatewayStatus.transactionStatus,
                gatewayOrderStatus: gatewayStatus.orderStatus,
                isPaid,
                referenceMatches,
                reconcileApplied: true,
              });
            }
          } else {
            logDokuPaymentStatusDiagnostic({
              correlationId,
              stage: "inquiry_executed",
              category: "inquiry_executed",
              reasonCode: isPaid
                ? "local_reference_mismatch"
                : "gateway_not_paid",
              httpStatus: 200,
              orderPaymentStatus: payment.order_payment_status,
              paymentStatus: payment.payment_status,
              paymentSessionState:
                latestPayment.payment_session_state ??
                payment.payment_session_state ??
                null,
              hasInvoiceNumber: true,
              gatewayTransactionStatus: gatewayStatus.transactionStatus,
              gatewayOrderStatus: gatewayStatus.orderStatus,
              isPaid,
              referenceMatches,
              reconcileApplied: false,
            });
          }
        }
      } catch (error) {
        // Active status inquiry is best-effort; keep returning local status.
        const failure = classifyInquiryFailure(error);
        logDokuPaymentStatusDiagnostic({
          correlationId,
          stage: "gateway_status_inquiry_failed",
          category: "gateway_status_inquiry_failed",
          reasonCode: failure.reasonCode,
          httpStatus: failure.httpStatus ?? 200,
          orderPaymentStatus: payment.order_payment_status,
          paymentStatus: payment.payment_status,
          paymentSessionState: payment.payment_session_state ?? null,
        });
      }
    }

    let paymentUrl: string | null = null;
    if (
      payment.payment_url &&
      ["active", "uncertain"].includes(payment.payment_session_state ?? "") &&
      payment.payment_expires_at &&
      Date.parse(payment.payment_expires_at) > Date.now()
    ) {
      try {
        paymentUrl = validateDokuPaymentUrl(
          payment.payment_url,
          checkoutUrlHost,
        );
      } catch {
        logDokuPaymentStatusDiagnostic({
          correlationId,
          stage: "payment_url_validation_failed",
          category: "payment_url_validation_failed",
          httpStatus: 503,
        });
        return NextResponse.json(
          { error: "Tautan pembayaran tidak valid. Hubungi dukungan." },
          { status: 503 },
        );
      }
    }

    const shippingFee = Number(orderRecord.shipping_fee ?? 0);
    const totalPrice = Number(orderRecord.total_price ?? 0);
    const paidAmount =
      payment.order_payment_status === "paid"
        ? totalPrice
        : Number(orderRecord.paid_amount ?? 0);
    const dpAmount =
      orderRecord.dp_amount !== null && orderRecord.dp_amount !== undefined
        ? Number(orderRecord.dp_amount)
        : null;
    const remainingAmount =
      payment.order_payment_status === "paid"
        ? 0
        : Math.max(0, totalPrice - paidAmount);
    const paymentScheme = orderRecord.payment_scheme === "dp" ? "dp" : "full";
    const paymentStage =
      paymentScheme === "dp"
        ? payment.order_payment_status === "pending"
          ? "dp"
          : "final"
        : "full";

    return NextResponse.json(
      {
        orderPaymentStatus: payment.order_payment_status,
        orderStatus: payment.order_status,
        paymentStatus: payment.payment_status,
        paymentSessionState: payment.payment_session_state,
        paymentExpiresAt: payment.payment_expires_at,
        paymentUrl,
        paymentScheme,
        paymentStage,
        shippingFee,
        totalPrice,
        dpAmount,
        paidAmount,
        remainingAmount,
        settlementOpenedAt: orderRecord.settlement_opened_at ?? null,
      },
      {
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      },
    );
  } catch {
    return statusLoadFailureResponse(
      correlationId,
      "payment_status_unexpected_error",
    );
  }
}
