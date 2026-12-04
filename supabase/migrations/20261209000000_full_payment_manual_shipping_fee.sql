BEGIN;

CREATE OR REPLACE FUNCTION public.admin_open_order_settlement(
  p_order_id uuid,
  p_shipping_fee numeric DEFAULT 0
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_open_order_settlement$
DECLARE
  v_order public.orders%ROWTYPE;
  v_shipping_fee numeric := COALESCE(p_shipping_fee, 0);
  v_new_total numeric;
  v_active_stage text;
  v_opened_at timestamptz;
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_order_settlement_forbidden';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_invalid';
  END IF;

  IF v_shipping_fee < 0
    OR v_shipping_fee <> pg_catalog.trunc(v_shipping_fee)
    OR v_shipping_fee > 999999999999
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_shipping_fee_invalid';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'admin_order_not_found';
  END IF;

  IF v_order.order_status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_not_eligible';
  END IF;

  IF v_order.payment_scheme = 'dp'
    AND v_order.payment_status = 'partially_paid'
  THEN
    v_active_stage := 'final';
  ELSIF v_order.payment_scheme = 'full'
    AND v_order.payment_status = 'pending'
    AND v_order.order_status = 'pending'
  THEN
    v_active_stage := 'full';
  ELSE
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_not_eligible';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payments AS payment
    WHERE payment.order_id = p_order_id
      AND payment.payment_stage = v_active_stage
      AND payment.payment_session_state IN ('creating', 'active', 'uncertain')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_payment_active';
  END IF;

  v_new_total := v_order.subtotal + v_shipping_fee - v_order.discount;

  IF v_active_stage = 'final' AND v_new_total <= v_order.paid_amount THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_not_eligible';
  END IF;
  IF v_active_stage = 'full' AND v_new_total <= 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_not_eligible';
  END IF;

  UPDATE public.orders AS target_order
  SET shipping_fee = v_shipping_fee,
      total_price = v_new_total,
      settlement_opened_at = COALESCE(
        target_order.settlement_opened_at,
        pg_catalog.now()
      ),
      updated_at = pg_catalog.now()
  WHERE target_order.id = p_order_id
  RETURNING settlement_opened_at INTO v_opened_at;

  RETURN v_opened_at;
END;
$admin_open_order_settlement$;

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
    IF v_order.settlement_opened_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023',
        MESSAGE = 'Admin belum menginput ongkos kirim lokal untuk pesanan ini';
    END IF;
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
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_order_invalid';
  END IF;
  IF p_expires_at IS NULL
    OR p_expires_at <= pg_catalog.now()
    OR p_expires_at > pg_catalog.now() + interval '65 minutes'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_expiry_invalid';
  END IF;

  BEGIN
    v_body := p_request_body::jsonb;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_request_invalid';
  END;

  v_amount_text := v_body #>> ARRAY['order', 'amount'];
  IF (v_body #>> ARRAY['order', 'invoice_number']) IS DISTINCT FROM v_expected_invoice
    OR v_amount_text IS NULL
    OR v_amount_text !~ '^[1-9][0-9]{0,11}$'
    OR v_amount_text::numeric IS DISTINCT FROM v_expected_amount
    OR (v_body #>> ARRAY['order', 'currency']) IS DISTINCT FROM 'IDR'
    OR (v_body #>> ARRAY['payment', 'payment_due_date']) IS DISTINCT FROM '60'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_payment_request_mismatch';
  END IF;

  IF FOUND
    AND v_payment.payment_session_state = 'uncertain'
    AND v_payment.payment_url IS NULL
    AND v_payment.payment_status = 'pending'
  THEN
    UPDATE public.payments AS payment
    SET gateway_request_id = p_request_id,
        gateway_request_body = p_request_body,
        gateway_expires_at = p_expires_at,
        payment_session_state = 'creating',
        reconciliation_error_code = NULL,
        next_reconcile_at = NULL,
        updated_at = pg_catalog.now()
    WHERE payment.id = v_payment.id
    RETURNING payment.* INTO v_payment;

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

  INSERT INTO public.payments (
    order_id,
    payment_gateway,
    payment_method,
    payment_stage,
    amount,
    payment_status,
    gateway_invoice_number,
    gateway_request_id,
    gateway_request_body,
    gateway_expires_at,
    payment_session_state
  )
  VALUES (
    v_order.id,
    'doku',
    'doku_checkout',
    v_payment_stage,
    v_expected_amount,
    'pending',
    v_expected_invoice,
    p_request_id,
    p_request_body,
    p_expires_at,
    'creating'
  )
  RETURNING * INTO v_payment;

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

CREATE OR REPLACE FUNCTION public.doku_expire_abandoned_pending_orders(
  p_grace_minutes integer DEFAULT 60
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $doku_expire_abandoned_pending_orders$
DECLARE
  v_order record;
  v_expired_count integer := 0;
BEGIN
  IF p_grace_minutes IS NULL OR p_grace_minutes < 1 OR p_grace_minutes > 10080 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'doku_abandoned_grace_invalid';
  END IF;

  FOR v_order IN
    SELECT target_order.id
    FROM public.orders AS target_order
    WHERE target_order.payment_status = 'pending'
      AND target_order.order_status = 'pending'
      AND (
        (
          target_order.payment_scheme = 'dp'
          AND target_order.created_at <=
            pg_catalog.now() - pg_catalog.make_interval(mins => p_grace_minutes)
        )
        OR (
          target_order.payment_scheme = 'full'
          AND target_order.settlement_opened_at IS NOT NULL
          AND target_order.settlement_opened_at <=
            pg_catalog.now() - pg_catalog.make_interval(mins => p_grace_minutes)
        )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.payments AS payment
        WHERE payment.order_id = target_order.id
      )
    ORDER BY target_order.created_at ASC
    LIMIT 50
    FOR UPDATE OF target_order SKIP LOCKED
  LOOP
    PERFORM public.doku_restore_order_inventory_once(v_order.id, NULL);

    UPDATE public.orders AS target_order
    SET payment_status = 'expired',
        order_status = 'cancelled',
        updated_at = pg_catalog.now()
    WHERE target_order.id = v_order.id
      AND target_order.payment_status = 'pending'
      AND target_order.order_status = 'pending'
      AND NOT EXISTS (
        SELECT 1
        FROM public.payments AS payment
        WHERE payment.order_id = target_order.id
      );

    IF FOUND THEN
      v_expired_count := v_expired_count + 1;
    END IF;
  END LOOP;

  RETURN v_expired_count;
END;
$doku_expire_abandoned_pending_orders$;

ALTER FUNCTION public.admin_open_order_settlement(uuid, numeric)
  OWNER TO postgres;
ALTER FUNCTION public.doku_begin_payment(uuid, text, text, timestamptz)
  OWNER TO postgres;
ALTER FUNCTION public.doku_expire_abandoned_pending_orders(integer)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_open_order_settlement(uuid, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_open_order_settlement(uuid, numeric)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.doku_begin_payment(uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doku_begin_payment(uuid, text, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.doku_expire_abandoned_pending_orders(integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doku_expire_abandoned_pending_orders(integer)
  TO service_role;

COMMIT;
