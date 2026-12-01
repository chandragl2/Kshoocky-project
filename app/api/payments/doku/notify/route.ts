import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDokuConfig } from "@/lib/doku/config";
import {
  logDokuNotificationDiagnostic,
  type DokuNotificationDiagnosticReasonCode,
} from "@/lib/doku/diagnostics";
import { verifyDokuNotification } from "@/lib/doku/notification";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

const maximumBodyLength = 65_536;

function classifyNotificationVerificationError(
  error: unknown,
): DokuNotificationDiagnosticReasonCode {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("headers are incomplete")) return "headers_incomplete";
  if (message.includes("timestamp")) return "timestamp_invalid";
  if (message.includes("signature")) return "signature_invalid";
  if (message.includes("valid json")) return "json_invalid";
  if (message.includes("request reference is missing")) {
    return "reference_missing";
  }
  if (
    message.includes("fields are invalid") ||
    message.includes("missing transaction or order") ||
    message.includes("transaction time")
  ) {
    return "payload_fields_invalid";
  }
  return "notification_verification_failed";
}

async function readRawBody(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maximumBodyLength) {
    throw new Error("notification_body_too_large");
  }
  if (!request.body) throw new Error("notification_body_missing");

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let bytesRead = 0;
  let body = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytesRead += value.byteLength;
    if (bytesRead > maximumBodyLength) {
      await reader.cancel();
      throw new Error("notification_body_too_large");
    }
    body += decoder.decode(value, { stream: true });
  }
  return body + decoder.decode();
}

export async function POST(request: NextRequest) {
  const correlationId = randomUUID();
  const headerFlags = {
    hasClientId: Boolean(request.headers.get("Client-Id")),
    hasRequestId: Boolean(request.headers.get("Request-Id")),
    hasTimestamp: Boolean(request.headers.get("Request-Timestamp")),
    hasSignature: Boolean(request.headers.get("Signature")),
  };

  let body: string;
  try {
    body = await readRawBody(request);
  } catch {
    logDokuNotificationDiagnostic({
      correlationId,
      stage: "body_read_failed",
      category: "body_read_failed",
      reasonCode: "body_too_large_or_missing",
      httpStatus: 413,
      ...headerFlags,
    });
    return NextResponse.json(
      { error: "Notifikasi tidak valid." },
      { status: 413 },
    );
  }
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) {
    logDokuNotificationDiagnostic({
      correlationId,
      stage: "content_type_invalid",
      category: "content_type_invalid",
      reasonCode: "unsupported_media_type",
      httpStatus: 415,
      ...headerFlags,
    });
    return NextResponse.json(
      { error: "Format notifikasi tidak didukung." },
      { status: 415 },
    );
  }

  let config;
  let serviceSupabase;
  try {
    config = getDokuConfig();
    serviceSupabase = createServiceRoleSupabaseClient();
  } catch {
    logDokuNotificationDiagnostic({
      correlationId,
      stage: "config_init_failed",
      category: "config_init_failed",
      reasonCode: "config_unavailable",
      httpStatus: 503,
      ...headerFlags,
    });
    return NextResponse.json(
      { error: "Notifikasi belum dapat diproses." },
      { status: 503 },
    );
  }

  let notification;
  try {
    notification = verifyDokuNotification({
      body,
      headers: {
        clientId: request.headers.get("Client-Id") ?? "",
        requestId: request.headers.get("Request-Id") ?? "",
        timestamp: request.headers.get("Request-Timestamp") ?? "",
        signature: request.headers.get("Signature") ?? "",
      },
      config,
      notificationUrl: config.notificationUrl,
    });
  } catch (error) {
    logDokuNotificationDiagnostic({
      correlationId,
      stage: "signature_or_payload_invalid",
      category: "signature_or_payload_invalid",
      reasonCode: classifyNotificationVerificationError(error),
      httpStatus: 401,
      ...headerFlags,
    });
    return NextResponse.json(
      { error: "Signature atau isi notifikasi tidak valid." },
      { status: 401 },
    );
  }

  const { data: outcome, error: processingError } = await serviceSupabase.rpc(
    "doku_record_notification",
    {
      p_event_id: notification.eventId,
      p_body_digest: notification.bodyDigest,
      p_invoice_number: notification.invoiceNumber,
      p_amount: notification.amount,
      p_original_request_id: notification.originalRequestId,
      p_gateway_transaction_id: notification.gatewayTransactionId,
      p_status: notification.status,
      p_event_time: notification.eventTime,
    },
  );
  if (processingError || !outcome) {
    const processingMessage =
      typeof processingError === "object" &&
      processingError !== null &&
      "message" in processingError &&
      typeof processingError.message === "string"
        ? processingError.message
        : "";
    if (
      processingMessage.includes("doku_notification_amount_mismatch") ||
      processingMessage.includes("doku_notification_transaction_mismatch") ||
      processingMessage.includes("doku_notification_reference_mismatch") ||
      processingMessage.includes("doku_notification_replay_conflict")
    ) {
      try {
        const { data: incidentId, error: incidentError } =
          await serviceSupabase.rpc("doku_record_reconciliation_incident", {
            p_source: "notification",
            p_event_id: notification.eventId,
            p_body_digest: notification.bodyDigest,
            p_payment_id: null,
            p_order_id: null,
            p_invoice_number: notification.invoiceNumber,
            p_amount: notification.amount,
            p_original_request_id: notification.originalRequestId,
            p_gateway_transaction_id: notification.gatewayTransactionId,
            p_existing_gateway_transaction_id: null,
            p_gateway_status: notification.status,
            p_gateway_transaction_status: notification.status,
            p_local_payment_status: null,
            p_local_order_payment_status: null,
            p_local_order_status: null,
            p_local_payment_session_state: null,
            p_reason_code: processingMessage.includes(
              "doku_notification_amount_mismatch",
            )
              ? "amount_mismatch"
              : processingMessage.includes("transaction_mismatch")
                ? "transaction_id_mismatch"
                : processingMessage.includes("replay_conflict")
                  ? "notification_replay_conflict"
                  : "reference_mismatch",
          });
        if (incidentError || !incidentId) {
          console.error(
            "DOKU notification incident could not be recorded.",
            incidentError,
          );
        }
      } catch (incidentError) {
        console.error(
          "DOKU notification incident RPC failed.",
          incidentError,
        );
      }
    }
    logDokuNotificationDiagnostic({
      correlationId,
      stage: "rpc_record_failed",
      category: "rpc_record_failed",
      reasonCode: "rpc_processing_failed",
      httpStatus: 503,
      ...headerFlags,
    });
    return NextResponse.json(
      { error: "Notifikasi belum dapat dicatat. DOKU dapat mengirim ulang." },
      { status: 503 },
    );
  }

  return NextResponse.json({ received: true, outcome }, { status: 200 });
}
