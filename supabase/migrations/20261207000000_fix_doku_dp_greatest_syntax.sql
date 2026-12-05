BEGIN;

CREATE OR REPLACE FUNCTION public.doku_record_notification(
  p_event_id text,
  p_body_digest text,
  p_invoice_number text,
  p_amount numeric,
  p_original_request_id text,
  p_gateway_transaction_id text,
  p_status text,
  p_event_time timestamptz
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $doku_record_notification$
DECLARE
  v_order_id uuid;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_existing_digest text;
  v_status text := pg_catalog.upper(pg_catalog.btrim(p_status));
  v_outcome text;
BEGIN
  IF p_event_id IS NULL
    OR pg_catalog.length(p_event_id) NOT BETWEEN 1 AND 128
    OR p_body_digest IS NULL
    OR pg_catalog.length(p_body_digest) <> 44
    OR p_invoice_number IS NULL
    OR p_amount IS NULL
    OR p_amount <= 0
    OR v_status IS NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_notification_invalid';
  END IF;

  SELECT payment.order_id
  INTO v_order_id
  FROM public.payments AS payment
  WHERE payment.payment_gateway = 'doku'
    AND payment.gateway_invoice_number = p_invoice_number;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002',
      MESSAGE = 'doku_invoice_not_found';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = v_order_id
  FOR UPDATE;

  SELECT payment.*
  INTO v_payment
  FROM public.payments AS payment
  WHERE payment.payment_gateway = 'doku'
    AND payment.gateway_invoice_number = p_invoice_number
  FOR UPDATE;

  IF v_payment.order_id IS DISTINCT FROM v_order.id
    OR v_payment.amount IS DISTINCT FROM p_amount
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_notification_amount_mismatch';
  END IF;
  IF p_original_request_id IS NOT NULL
    AND v_payment.gateway_request_id IS DISTINCT FROM p_original_request_id
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_notification_reference_mismatch';
  END IF;
  IF p_gateway_transaction_id IS NOT NULL
    AND v_payment.gateway_transaction_id IS NOT NULL
    AND v_payment.gateway_transaction_id IS DISTINCT FROM p_gateway_transaction_id
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_notification_transaction_mismatch';
  END IF;

  SELECT event.body_digest
  INTO v_existing_digest
  FROM public.doku_webhook_events AS event
  WHERE event.gateway = 'doku'
    AND event.event_id = p_event_id
  FOR UPDATE;
  IF FOUND THEN
    IF v_existing_digest IS DISTINCT FROM p_body_digest THEN
      RAISE EXCEPTION USING ERRCODE = '22023',
        MESSAGE = 'doku_notification_replay_conflict';
    END IF;
    RETURN 'duplicate';
  END IF;

  IF v_status IN ('SUCCESS', 'EXPIRED') AND (
    p_original_request_id IS NULL
    OR v_payment.gateway_request_id IS DISTINCT FROM p_original_request_id
  ) THEN
    v_outcome := 'reference_missing';
  ELSIF v_status = 'SUCCESS' THEN
    IF v_payment.payment_stage = 'dp' THEN
      IF v_payment.payment_status = 'paid'
        AND v_order.payment_status IN ('partially_paid', 'paid')
      THEN
        v_outcome := 'already_paid';
      ELSIF v_order.order_status = 'cancelled'
        OR v_payment.payment_status IN ('expired', 'cancelled')
        OR v_order.payment_status NOT IN ('pending', 'partially_paid')
      THEN
        v_outcome := 'contradictory_success';
      ELSE
        UPDATE public.payments AS payment
        SET payment_status = 'paid',
            paid_at = COALESCE(payment.paid_at, p_event_time, pg_catalog.now()),
            gateway_transaction_id = COALESCE(
              p_gateway_transaction_id, payment.gateway_transaction_id
            ),
            payment_session_state = NULL,
            next_reconcile_at = NULL,
            reconciliation_error_code = NULL,
            last_notification_status = v_status,
            updated_at = pg_catalog.now()
        WHERE payment.id = v_payment.id
          AND payment.payment_status = 'pending';

        UPDATE public.orders AS target_order
        SET payment_status = 'partially_paid',
            paid_amount = GREATEST(target_order.paid_amount, v_payment.amount),
            updated_at = pg_catalog.now()
        WHERE target_order.id = v_order.id
          AND target_order.payment_status = 'pending'
          AND target_order.order_status <> 'cancelled';
        v_outcome := 'success_applied';
      END IF;
    ELSE
      IF v_order.payment_status = 'paid' AND v_payment.payment_status = 'paid' THEN
        v_outcome := 'already_paid';
      ELSIF v_order.payment_status = 'paid'
        OR v_order.order_status = 'cancelled'
        OR v_payment.payment_status IN ('expired', 'cancelled')
      THEN
        v_outcome := 'contradictory_success';
      ELSE
        UPDATE public.payments AS payment
        SET payment_status = 'paid',
            paid_at = COALESCE(payment.paid_at, p_event_time, pg_catalog.now()),
            gateway_transaction_id = COALESCE(
              p_gateway_transaction_id, payment.gateway_transaction_id
            ),
            payment_session_state = NULL,
            next_reconcile_at = NULL,
            reconciliation_error_code = NULL,
            last_notification_status = v_status,
            updated_at = pg_catalog.now()
        WHERE payment.id = v_payment.id
          AND payment.payment_status = 'pending';

        UPDATE public.orders AS target_order
        SET payment_status = 'paid',
            paid_amount = target_order.total_price,
            updated_at = pg_catalog.now()
        WHERE target_order.id = v_order.id
          AND target_order.payment_status IN ('pending', 'partially_paid')
          AND target_order.order_status <> 'cancelled';
        v_outcome := 'success_applied';
      END IF;
    END IF;
  ELSIF v_status = 'EXPIRED' THEN
    IF v_order.payment_status = 'paid' OR v_payment.payment_status = 'paid' THEN
      v_outcome := 'contradictory_expiry';
    ELSIF v_payment.payment_stage = 'final'
      AND v_order.payment_status = 'partially_paid'
      AND v_payment.payment_status = 'pending'
    THEN
      UPDATE public.payments AS payment
      SET payment_status = 'expired',
          payment_session_state = 'expired',
          expired_at = pg_catalog.now(),
          next_reconcile_at = NULL,
          reconciliation_error_code = NULL,
          updated_at = pg_catalog.now()
      WHERE payment.id = v_payment.id;
      v_outcome := 'expired';
    ELSIF v_order.payment_status = 'pending'
      AND v_order.order_status = 'pending'
      AND v_payment.payment_status = 'pending'
      AND v_payment.payment_session_state IN ('active', 'uncertain')
      AND v_payment.gateway_expires_at <= pg_catalog.now()
    THEN
      v_outcome := public.doku_expire_payment(
        v_payment.id,
        p_invoice_number,
        p_amount,
        p_original_request_id
      );
    ELSE
      v_outcome := 'expiry_not_applied';
    END IF;
  ELSIF v_status = 'FAILED' THEN
    v_outcome := 'checkout_failed_ignored';
  ELSIF v_status = 'PENDING' THEN
    v_outcome := 'pending_ignored';
  ELSE
    v_outcome := 'unknown_status_ignored';
  END IF;

  INSERT INTO public.doku_webhook_events (
    gateway, event_id, body_digest, invoice_number,
    transaction_status, outcome
  )
  VALUES (
    'doku', p_event_id, p_body_digest, p_invoice_number, v_status, v_outcome
  );

  IF v_status <> 'SUCCESS' AND v_status <> 'EXPIRED' THEN
    UPDATE public.payments AS payment
    SET last_notification_status = v_status,
        updated_at = pg_catalog.now()
    WHERE payment.id = v_payment.id
      AND payment.payment_status = 'pending';
  END IF;

  RETURN v_outcome;
END;
$doku_record_notification$;

CREATE OR REPLACE FUNCTION public.doku_record_reconciliation(
  p_payment_id uuid,
  p_status text,
  p_invoice_number text,
  p_amount numeric,
  p_original_request_id text,
  p_gateway_transaction_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $doku_record_reconciliation$
DECLARE
  v_order_id uuid;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_status text := pg_catalog.upper(pg_catalog.btrim(p_status));
BEGIN
  SELECT payment.order_id
  INTO v_order_id
  FROM public.payments AS payment
  WHERE payment.id = p_payment_id
    AND payment.payment_gateway = 'doku';
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'doku_payment_not_found';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = v_order_id
  FOR UPDATE;

  SELECT payment.*
  INTO v_payment
  FROM public.payments AS payment
  WHERE payment.id = p_payment_id
  FOR UPDATE;

  IF v_payment.gateway_invoice_number IS DISTINCT FROM p_invoice_number
    OR v_payment.amount IS DISTINCT FROM p_amount
    OR v_payment.gateway_request_id IS DISTINCT FROM p_original_request_id
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_reconciliation_reference_mismatch';
  END IF;

  IF p_gateway_transaction_id IS NOT NULL
    AND v_payment.gateway_transaction_id IS NOT NULL
    AND v_payment.gateway_transaction_id IS DISTINCT FROM p_gateway_transaction_id
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_reconciliation_transaction_mismatch';
  END IF;

  IF v_status = 'EXPIRED' THEN
    IF v_payment.payment_stage = 'final'
      AND v_order.payment_status = 'partially_paid'
      AND v_payment.payment_status = 'pending'
    THEN
      UPDATE public.payments AS payment
      SET payment_status = 'expired',
          payment_session_state = 'expired',
          expired_at = pg_catalog.now(),
          next_reconcile_at = NULL,
          reconciliation_error_code = NULL,
          updated_at = pg_catalog.now()
      WHERE payment.id = p_payment_id;
      RETURN 'expired';
    END IF;
    RETURN public.doku_expire_payment(
      p_payment_id,
      p_invoice_number,
      p_amount,
      p_original_request_id
    );
  END IF;

  IF v_status <> 'SUCCESS'
    AND v_status <> 'PENDING'
    AND v_status <> 'FAILED'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023',
      MESSAGE = 'doku_reconciliation_status_unknown';
  END IF;

  IF v_status IN ('PENDING', 'FAILED')
    AND (
      v_payment.payment_status = 'paid'
      OR v_order.payment_status = 'paid'
    )
  THEN
    RETURN 'already_paid';
  END IF;

  IF v_status <> 'SUCCESS' THEN
    UPDATE public.payments AS payment
    SET reconciliation_error_code = CASE
          WHEN v_status ~ '^[A-Z0-9_]{1,50}$'
            THEN 'gateway_status_' || pg_catalog.lower(v_status)
          ELSE 'gateway_status_unknown'
        END,
        next_reconcile_at = pg_catalog.now() + interval '15 minutes',
        gateway_transaction_id = CASE
          WHEN gateway_transaction_id IS NULL THEN p_gateway_transaction_id
          ELSE gateway_transaction_id
        END,
        updated_at = pg_catalog.now()
    WHERE payment.id = p_payment_id;
    RETURN 'pending';
  END IF;

  IF v_order.order_status IN ('cancelled', 'completed')
    OR v_order.payment_status IN ('expired', 'failed', 'refunded')
    OR v_payment.payment_status IN ('expired', 'cancelled', 'failed', 'refunded')
  THEN
    INSERT INTO public.doku_reconciliation_incidents (
      incident_key, gateway, source, payment_id, order_id, invoice_number, amount,
      original_request_id, gateway_transaction_id,
      existing_gateway_transaction_id, gateway_status,
      gateway_transaction_status, local_payment_status,
      local_order_payment_status, local_order_status,
      payment_session_state, reason_code
    )
    VALUES (
      'payment:' || v_payment.id::text || ':contradictory_success:' || v_status || ':' ||
        COALESCE(p_gateway_transaction_id, v_payment.gateway_transaction_id, 'none'),
      'doku', 'reconciliation', v_payment.id, v_order.id,
      v_payment.gateway_invoice_number, v_payment.amount,
      v_payment.gateway_request_id, p_gateway_transaction_id,
      v_payment.gateway_transaction_id, v_status, v_status,
      v_payment.payment_status, v_order.payment_status,
      v_order.order_status, v_payment.payment_session_state,
      'contradictory_success'
    )
    ON CONFLICT DO NOTHING;
    RETURN 'contradictory_success';
  END IF;

  IF v_payment.payment_stage = 'dp' THEN
    IF v_payment.payment_status = 'paid'
      AND v_order.payment_status IN ('partially_paid', 'paid')
    THEN
      RETURN 'already_paid';
    END IF;

    UPDATE public.payments AS payment
    SET payment_status = 'paid',
        paid_at = COALESCE(payment.paid_at, pg_catalog.now()),
        gateway_transaction_id = CASE
          WHEN payment.gateway_transaction_id IS NULL
            THEN p_gateway_transaction_id
          ELSE payment.gateway_transaction_id
        END,
        payment_session_state = NULL,
        next_reconcile_at = NULL,
        reconciliation_error_code = NULL,
        last_notification_status = 'SUCCESS',
        updated_at = pg_catalog.now()
    WHERE payment.id = p_payment_id
      AND payment.payment_status IN ('pending', 'paid');

    UPDATE public.orders AS target_order
    SET payment_status = 'partially_paid',
        paid_amount = GREATEST(target_order.paid_amount, v_payment.amount),
        updated_at = pg_catalog.now()
    WHERE target_order.id = v_order.id
      AND target_order.payment_status IN ('pending', 'partially_paid')
      AND target_order.order_status NOT IN ('cancelled', 'completed');

    RETURN 'success_applied';
  END IF;

  IF v_payment.payment_status = 'paid'
    AND v_order.payment_status = 'paid'
  THEN
    RETURN 'already_paid';
  END IF;

  UPDATE public.payments AS payment
  SET payment_status = 'paid',
      paid_at = COALESCE(payment.paid_at, pg_catalog.now()),
      gateway_transaction_id = CASE
        WHEN payment.gateway_transaction_id IS NULL
          THEN p_gateway_transaction_id
        ELSE payment.gateway_transaction_id
      END,
      payment_session_state = NULL,
      next_reconcile_at = NULL,
      reconciliation_error_code = NULL,
      last_notification_status = 'SUCCESS',
      updated_at = pg_catalog.now()
  WHERE payment.id = p_payment_id
    AND payment.payment_status IN ('pending', 'paid');

  UPDATE public.orders AS target_order
  SET payment_status = 'paid',
      paid_amount = target_order.total_price,
      updated_at = pg_catalog.now()
  WHERE target_order.id = v_order.id
    AND target_order.payment_status IN ('pending', 'partially_paid', 'paid')
    AND target_order.order_status NOT IN ('cancelled', 'completed');

  IF v_payment.payment_status = 'paid'
    OR v_order.payment_status = 'paid'
  THEN
    RETURN 'paid_state_repaired';
  END IF;
  RETURN 'success_applied';
END;
$doku_record_reconciliation$;

ALTER FUNCTION public.doku_record_notification(
  text, text, text, numeric, text, text, text, timestamptz
) OWNER TO postgres;
ALTER FUNCTION public.doku_record_reconciliation(
  uuid, text, text, numeric, text, text
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.doku_record_notification(
  text, text, text, numeric, text, text, text, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doku_record_notification(
  text, text, text, numeric, text, text, text, timestamptz
) TO service_role;

REVOKE ALL ON FUNCTION public.doku_record_reconciliation(
  uuid, text, text, numeric, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doku_record_reconciliation(
  uuid, text, text, numeric, text, text
) TO service_role;

COMMIT;
