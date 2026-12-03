BEGIN;

ALTER TABLE public.shipments
  ADD COLUMN IF NOT EXISTS shipping_courier text;

CREATE OR REPLACE FUNCTION public.admin_ship_order(
  p_order_id uuid,
  p_shipping_courier text,
  p_tracking_number text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $admin_ship_order$
DECLARE
  v_order public.orders%ROWTYPE;
  v_courier text := pg_catalog.btrim(COALESCE(p_shipping_courier, ''));
  v_tracking_number text := pg_catalog.btrim(COALESCE(p_tracking_number, ''));
  v_shipment_id uuid;
BEGIN
  IF public.is_admin() IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'admin_shipment_forbidden';
  END IF;

  IF p_order_id IS NULL
    OR pg_catalog.length(v_courier) NOT BETWEEN 1 AND 100
    OR pg_catalog.length(v_tracking_number) NOT BETWEEN 1 AND 128
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_shipment_invalid';
  END IF;

  SELECT target_order.*
  INTO v_order
  FROM public.orders AS target_order
  WHERE target_order.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'admin_order_not_found';
  END IF;

  IF v_order.payment_status <> 'paid' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_unpaid_order_cannot_ship';
  END IF;

  IF v_order.order_status NOT IN ('processing', 'shipped') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'admin_order_transition_invalid';
  END IF;

  INSERT INTO public.shipments (
    order_id,
    shipping_courier,
    tracking_number,
    current_status,
    updated_at
  )
  VALUES (
    p_order_id,
    v_courier,
    v_tracking_number,
    'JAKARTA_WH',
    pg_catalog.now()
  )
  ON CONFLICT (order_id) DO UPDATE
  SET shipping_courier = EXCLUDED.shipping_courier,
      tracking_number = EXCLUDED.tracking_number,
      current_status = CASE
        WHEN public.shipments.current_status = 'DELIVERED'
          THEN public.shipments.current_status
        ELSE 'JAKARTA_WH'
      END,
      updated_at = pg_catalog.now()
  RETURNING id INTO v_shipment_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.shipment_logs AS log_row
    WHERE log_row.shipment_id = v_shipment_id
      AND log_row.status_title = 'JAKARTA_WH'
  ) THEN
    INSERT INTO public.shipment_logs (
      shipment_id,
      status_title,
      location,
      description
    )
    VALUES (
      v_shipment_id,
      'JAKARTA_WH',
      'Indonesia',
      'Paket dikirim via ' || v_courier || ' (Resi: ' || v_tracking_number || ')'
    );
  END IF;

  UPDATE public.orders AS target_order
  SET order_status = 'shipped',
      updated_at = pg_catalog.now()
  WHERE target_order.id = p_order_id;

  RETURN v_shipment_id;
END;
$admin_ship_order$;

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
      DISTINCT target_order.order_number::text
      ORDER BY target_order.order_number::text
    ) AS order_numbers
  FROM public.order_items AS item
  JOIN public.orders AS target_order ON target_order.id = item.order_id
  WHERE target_order.payment_status = 'paid'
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

ALTER FUNCTION public.admin_ship_order(uuid, text, text) OWNER TO postgres;
ALTER FUNCTION public.admin_get_supplier_recap(text) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.admin_ship_order(uuid, text, text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_ship_order(uuid, text, text)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_supplier_recap(text)
  FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_get_supplier_recap(text)
  TO authenticated;

COMMIT;
