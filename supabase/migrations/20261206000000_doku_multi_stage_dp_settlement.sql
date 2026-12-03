BEGIN;

CREATE OR REPLACE FUNCTION public.admin_open_order_settlement(p_order_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_open_order_settlement$
DECLARE
  v_order public.orders%ROWTYPE;
  v_opened_at timestamptz;
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_order_settlement_forbidden';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_invalid';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'admin_order_not_found';
  END IF;

  IF v_order.payment_scheme <> 'dp'
    OR v_order.payment_status <> 'partially_paid'
    OR v_order.order_status IN ('cancelled', 'completed')
    OR v_order.total_price <= v_order.paid_amount
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_not_eligible';
  END IF;

  UPDATE public.orders AS target_order
  SET settlement_opened_at = COALESCE(
        target_order.settlement_opened_at,
        pg_catalog.timezone('utc', pg_catalog.now())
      ),
      updated_at = pg_catalog.now()
  WHERE target_order.id = p_order_id
  RETURNING settlement_opened_at INTO v_opened_at;

  RETURN v_opened_at;
END;
$admin_open_order_settlement$;

CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_id uuid,
  p_order_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_update_order_status$
DECLARE
  v_order public.orders%ROWTYPE;
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_order_status_forbidden';
  END IF;
  IF p_order_id IS NULL OR p_order_status IS NULL OR p_order_status NOT IN (
    'pending', 'processing', 'shipped', 'delivered', 'completed', 'cancelled'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_status_invalid';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'admin_order_not_found';
  END IF;
  IF p_order_status = 'processing'
    AND v_order.payment_status NOT IN ('paid', 'partially_paid')
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_unpaid_order_cannot_process';
  END IF;
  IF v_order.order_status = p_order_status THEN
    RETURN;
  END IF;
  IF NOT (
    (v_order.order_status = 'pending' AND p_order_status IN ('processing', 'cancelled'))
    OR (v_order.order_status = 'processing' AND p_order_status IN ('shipped', 'cancelled'))
    OR (v_order.order_status = 'shipped' AND p_order_status = 'delivered')
    OR (v_order.order_status = 'delivered' AND p_order_status = 'completed')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_transition_invalid';
  END IF;

  IF p_order_status = 'cancelled' THEN
    IF v_order.payment_status IN ('paid', 'partially_paid') THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_paid_order_cannot_cancel';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.payments AS payment
      WHERE payment.order_id = p_order_id
        AND payment.payment_gateway = 'doku'
        AND payment.payment_session_state IN ('creating', 'active', 'uncertain')
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_doku_payment_active';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.shipments AS shipment
      WHERE shipment.order_id = p_order_id
        AND shipment.current_status IN (
          'IN_TRANSIT', 'CUSTOMS', 'JAKARTA_WH', 'DELIVERED'
        )
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_cannot_cancel_after_shipment';
    END IF;

    PERFORM public.doku_restore_order_inventory_once(p_order_id, auth.uid());
  END IF;

  UPDATE public.orders AS target_order
  SET order_status = p_order_status,
      updated_at = pg_catalog.now()
  WHERE target_order.id = p_order_id;
END;
$admin_update_order_status$;

CREATE OR REPLACE FUNCTION public.admin_get_supplier_recap(
  p_order_status text DEFAULT 'all_active'
)
RETURNS TABLE (
  product_title text,
  variant_sku_snapshot text,
  variant_label_snapshot text,
  variant_options_snapshot jsonb,
  total_quantity bigint,
  order_count bigint,
  order_numbers text[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_get_supplier_recap$
DECLARE
  v_filter text := COALESCE(pg_catalog.btrim(p_order_status), 'all_active');
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_recap_forbidden';
  END IF;

  IF v_filter NOT IN ('all_active', 'pending', 'processing') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_recap_status_invalid';
  END IF;

  RETURN QUERY
  SELECT
    item.product_title::text,
    item.variant_sku_snapshot::text,
    item.variant_label_snapshot::text,
    item.variant_options_snapshot,
    pg_catalog.sum(item.quantity)::bigint AS total_quantity,
    pg_catalog.count(DISTINCT target_order.id)::bigint AS order_count,
    pg_catalog.array_agg(
      DISTINCT (
        target_order.order_number::text
        || CASE
          WHEN target_order.payment_status = 'partially_paid' THEN ' (DP)'
          ELSE ''
        END
      )
      ORDER BY (
        target_order.order_number::text
        || CASE
          WHEN target_order.payment_status = 'partially_paid' THEN ' (DP)'
          ELSE ''
        END
      )
    ) AS order_numbers
  FROM public.order_items AS item
  JOIN public.orders AS target_order ON target_order.id = item.order_id
  WHERE target_order.payment_status IN ('paid', 'partially_paid')
    AND (
      (v_filter = 'all_active' AND target_order.order_status IN ('pending', 'processing'))
      OR (v_filter = 'pending' AND target_order.order_status = 'pending')
      OR (v_filter = 'processing' AND target_order.order_status = 'processing')
    )
  GROUP BY
    item.product_title,
    item.variant_sku_snapshot,
    item.variant_label_snapshot,
    item.variant_options_snapshot
  ORDER BY
    pg_catalog.sum(item.quantity) DESC,
    item.product_title ASC;
END;
$admin_get_supplier_recap$;

CREATE OR REPLACE FUNCTION public.doku_begin_payment(
  p_order_id uuid,
  p_request_id text,
  p_request_body text,
  p_expires_at timestamptz
)
RETURNS TABLE (
  payment_id uuid,
  gateway_invoice_number text,
  gateway_request_id text,
  gateway_request_body text,
  payment_status text,
  payment_session_state text,
  payment_url text,
  gateway_expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $doku_begin_payment$
DECLARE
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_body jsonb;
  v_amount_text text;
  v_payment_stage text;
  v_expected_invoice text;
  v_expected_amount numeric;
BEGIN
  IF p_order_id IS NULL
    OR p_request_id IS NULL
    OR pg_catalog.length(p_request_id) NOT BETWEEN 1 AND 128
    OR p_request_body IS NULL
    OR pg_catalog.length(p_request_body) > 32768
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_request_invalid';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'doku_order_not_found';
  END IF;

  IF v_order.payment_scheme = 'dp'
    AND v_order.payment_status = 'pending'
    AND v_order.order_status = 'pending'
  THEN
    v_payment_stage := 'dp';
    v_expected_invoice := v_order.order_number || '-DP';
    v_expected_amount := v_order.dp_amount;
  ELSIF v_order.payment_scheme = 'dp'
    AND v_order.payment_status = 'partially_paid'
    AND v_order.order_status IN ('pending', 'processing')
  THEN
    IF v_order.settlement_opened_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023',
        MESSAGE = 'Tagihan pelunasan belum dibuka oleh admin';
    END IF;
    v_payment_stage := 'final';
    v_expected_invoice := v_order.order_number || '-FINAL';
    v_expected_amount := v_order.total_price - v_order.paid_amount;
  ELSIF v_order.payment_scheme = 'full'
    AND v_order.payment_status = 'pending'
    AND v_order.order_status = 'pending'
  THEN
    v_payment_stage := 'full';
    v_expected_invoice := v_order.order_number;
    v_expected_amount := v_order.total_price;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_order_not_payable';
  END IF;

  SELECT payment.*
  INTO v_payment
  FROM public.payments AS payment
  WHERE payment.order_id = p_order_id
    AND payment.payment_gateway = 'doku'
    AND payment.payment_stage = v_payment_stage
    AND payment.payment_session_state IN ('creating', 'active', 'uncertain')
  ORDER BY payment.created_at DESC
  LIMIT 1
  FOR UPDATE;
  IF FOUND AND NOT (
    v_payment.payment_session_state = 'uncertain'
    AND v_payment.payment_url IS NULL
    AND v_payment.payment_status = 'pending'
  ) THEN
    RETURN QUERY SELECT
      v_payment.id,
      v_payment.gateway_invoice_number,
      v_payment.gateway_request_id,
      v_payment.gateway_request_body,
      v_payment.payment_status::text,
      v_payment.payment_session_state,
      v_payment.payment_url,
      v_payment.gateway_expires_at;
    RETURN;
  END IF;

  IF v_expected_amount IS NULL
    OR v_expected_amount <= 0
    OR v_expected_amount <> pg_catalog.trunc(v_expected_amount)
    OR v_expected_amount > 999999999999
    OR pg_catalog.length(v_expected_invoice) > 30
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_order_amount_invalid';
  END IF;
  IF p_expires_at IS NULL
    OR p_expires_at <= pg_catalog.now()
    OR p_expires_at > pg_catalog.now() + interval '65 minutes'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_expiry_invalid';
  END IF;

  BEGIN
    v_body := p_request_body::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_body_invalid';
  END;
  v_amount_text := v_body #>> '{order,amount}';
  IF v_body #>> '{order,invoice_number}' IS DISTINCT FROM v_expected_invoice
    OR v_amount_text IS NULL
    OR v_amount_text !~ '^[0-9]{1,12}$'
    OR v_amount_text::numeric IS DISTINCT FROM v_expected_amount
    OR v_body #>> '{order,currency}' IS DISTINCT FROM 'IDR'
    OR v_body #>> '{payment,payment_due_date}' IS DISTINCT FROM '60'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_body_mismatch';
  END IF;

  IF v_payment.id IS NOT NULL THEN
    UPDATE public.payments AS payment
    SET gateway_request_id = p_request_id,
        gateway_request_body = p_request_body,
        gateway_expires_at = p_expires_at,
        expired_at = p_expires_at,
        payment_session_state = 'creating',
        next_reconcile_at = p_expires_at,
        reconciliation_error_code = NULL,
        updated_at = pg_catalog.now()
    WHERE payment.id = v_payment.id
      AND payment.payment_gateway = 'doku'
      AND payment.payment_stage = v_payment_stage
      AND payment.payment_status = 'pending'
      AND payment.payment_session_state = 'uncertain'
      AND payment.payment_url IS NULL
    RETURNING * INTO v_payment;
  ELSE
    INSERT INTO public.payments (
      order_id, payment_method, payment_gateway, payment_stage, payment_status,
      amount, expired_at, gateway_invoice_number, gateway_request_id,
      gateway_request_body, gateway_expires_at, payment_session_state,
      next_reconcile_at
    )
    VALUES (
      v_order.id, 'DOKU Checkout', 'doku', v_payment_stage, 'pending',
      v_expected_amount, p_expires_at, v_expected_invoice, p_request_id,
      p_request_body, p_expires_at, 'creating', p_expires_at
    )
    RETURNING * INTO v_payment;
  END IF;

  RETURN QUERY SELECT
    v_payment.id,
    v_payment.gateway_invoice_number,
    v_payment.gateway_request_id,
    v_payment.gateway_request_body,
    v_payment.payment_status::text,
    v_payment.payment_session_state,
    v_payment.payment_url,
    v_payment.gateway_expires_at;
END;
$doku_begin_payment$;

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
    OR v_status = ''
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
            paid_amount = pg_catalog.greatest(target_order.paid_amount, v_payment.amount),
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
        paid_amount = pg_catalog.greatest(target_order.paid_amount, v_payment.amount),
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

ALTER FUNCTION public.admin_open_order_settlement(uuid) OWNER TO postgres;
ALTER FUNCTION public.admin_update_order_status(uuid, text) OWNER TO postgres;
ALTER FUNCTION public.admin_get_supplier_recap(text) OWNER TO postgres;
ALTER FUNCTION public.doku_begin_payment(uuid, text, text, timestamptz) OWNER TO postgres;
ALTER FUNCTION public.doku_record_notification(
  text, text, text, numeric, text, text, text, timestamptz
) OWNER TO postgres;
ALTER FUNCTION public.doku_record_reconciliation(
  uuid, text, text, numeric, text, text
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_open_order_settlement(uuid)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_open_order_settlement(uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_order_status(uuid, text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(uuid, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_supplier_recap(text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_supplier_recap(text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.doku_begin_payment(uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doku_begin_payment(uuid, text, text, timestamptz)
  TO service_role;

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
