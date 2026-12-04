BEGIN;

DROP FUNCTION IF EXISTS public.admin_open_order_settlement(uuid);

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

  IF v_order.payment_scheme <> 'dp'
    OR v_order.payment_status <> 'partially_paid'
    OR v_order.order_status IN ('cancelled', 'completed')
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_not_eligible';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payments AS payment
    WHERE payment.order_id = p_order_id
      AND payment.payment_stage = 'final'
      AND payment.payment_session_state IN ('creating', 'active', 'uncertain')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_settlement_payment_active';
  END IF;

  v_new_total := v_order.subtotal + v_shipping_fee - v_order.discount;

  IF v_new_total <= v_order.paid_amount THEN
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

ALTER FUNCTION public.admin_open_order_settlement(uuid, numeric)
  OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_open_order_settlement(uuid, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_open_order_settlement(uuid, numeric)
  TO authenticated, service_role;

COMMIT;
