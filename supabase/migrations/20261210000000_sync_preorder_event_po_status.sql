BEGIN;

UPDATE public.products AS product
SET po_status = 'preorder',
    updated_at = pg_catalog.now()
WHERE product.po_status <> 'preorder'
  AND EXISTS (
    SELECT 1
    FROM public.preorder_event_products AS pep
    WHERE pep.product_id = product.id
  );

CREATE OR REPLACE FUNCTION public.sync_product_po_status_on_preorder_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $sync_product_po_status_on_preorder_event$
BEGIN
  UPDATE public.products AS product
  SET po_status = 'preorder',
      updated_at = pg_catalog.now()
  WHERE product.id = NEW.product_id
    AND product.po_status <> 'preorder';

  RETURN NEW;
END;
$sync_product_po_status_on_preorder_event$;

ALTER FUNCTION public.sync_product_po_status_on_preorder_event()
  OWNER TO postgres;

DROP TRIGGER IF EXISTS trg_sync_product_po_status_on_preorder_event
  ON public.preorder_event_products;

CREATE TRIGGER trg_sync_product_po_status_on_preorder_event
  AFTER INSERT OR UPDATE OF product_id
  ON public.preorder_event_products
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_product_po_status_on_preorder_event();

COMMIT;
