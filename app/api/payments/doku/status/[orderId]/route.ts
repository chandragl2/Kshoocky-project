import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDokuCheckoutStatus } from "@/lib/doku/check-status";
import { validateDokuPaymentUrl } from "@/lib/doku/checkout";
import { getDokuCheckoutUrlHost, getDokuConfig } from "@/lib/doku/config";
import {
  logDokuPaymentStatusDiagnostic,
  type DokuPaymentStatusDiagnosticCategory,
} from "@/lib/doku/diagnostics";
import {
  createAuthenticatedSupabaseClient,
  createServiceRoleSupabaseClient,
} from "@/lib/supabase/server";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
      .select("id")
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

    if (
      payment.order_payment_status === "pending" &&
      payment.payment_status === "pending" &&
      ["active", "uncertain"].includes(payment.payment_session_state ?? "")
    ) {
      try {
        const config = getDokuConfig();
        const { data: latestPayment, error: latestPaymentError } =
          await serviceSupabase
            .from("payments")
            .select(
              "id, amount, gateway_invoice_number, gateway_request_id, gateway_transaction_id",
            )
            .eq("order_id", orderId)
            .eq("payment_gateway", "doku")
            .eq("payment_status", "pending")
            .in("payment_session_state", ["active", "uncertain"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

        if (
          !latestPaymentError &&
          latestPayment?.gateway_invoice_number &&
          latestPayment.gateway_request_id
        ) {
          const gatewayStatus = await getDokuCheckoutStatus({
            config,
            invoiceNumber: latestPayment.gateway_invoice_number,
          });
          const isPaid =
            gatewayStatus.transactionStatus === "SUCCESS" ||
            gatewayStatus.transactionStatus === "PAID" ||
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
                httpStatus: 200,
              });
            } else {
              const { data: refreshedStatuses, error: refreshError } =
                await serviceSupabase.rpc("doku_get_order_payment_status", {
                  p_order_id: orderId,
                });
              if (!refreshError && refreshedStatuses?.[0]) {
                payment = refreshedStatuses[0];
              }
            }
          }
        }
      } catch {
        // Active status inquiry is best-effort; keep returning local status.
        logDokuPaymentStatusDiagnostic({
          correlationId,
          stage: "gateway_status_inquiry_failed",
          category: "gateway_status_inquiry_failed",
          httpStatus: 200,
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

    return NextResponse.json({
      orderPaymentStatus: payment.order_payment_status,
      orderStatus: payment.order_status,
      paymentStatus: payment.payment_status,
      paymentSessionState: payment.payment_session_state,
      paymentExpiresAt: payment.payment_expires_at,
      paymentUrl,
    });
  } catch {
    return statusLoadFailureResponse(
      correlationId,
      "payment_status_unexpected_error",
    );
  }
}
