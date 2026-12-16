-- Requires migration 219. No historical prices, balances or stock are rewritten.
begin;
alter table public.products drop constraint if exists products_insumo_use_check;
alter table public.products add constraint products_insumo_use_check check (insumo_use in
 ('fabricacion','ensamblado','ensamblado_venta','fabricacion_venta','fabricacion_ensamblado','fabricacion_ensamblado_venta'));

alter table public.supplier_bills add column quotation jsonb;
alter table public.supplier_bill_lines add column reference_usd numeric check (reference_usd >= 0);
alter function public.save_supplier_bill(jsonb,uuid) rename to save_supplier_bill_without_quotation;

create function public.save_supplier_bill(p_payload jsonb,p_user uuid)
returns uuid language plpgsql set search_path=public,pg_temp as $$
declare
 v_id uuid; v_quote jsonb:=nullif(p_payload->'quotation','null'::jsonb);
 v_line jsonb; v_rate numeric; v_usd numeric; v_date date; v_references integer:=0;
begin
 -- Serialize validation, the existing financial operation, metadata and audit.
 perform 1 from public.suppliers where id=(p_payload->>'supplierId')::uuid for update;
 perform pg_advisory_xact_lock(hashtextextended((p_payload->>'id'),219));
 if exists(select 1 from supplier_bill_events where request_id=(p_payload->>'requestId')::uuid) then
   -- The original function verifies the actor and exact payload on retries.
   return public.save_supplier_bill_without_quotation(p_payload,p_user);
 end if;
 if coalesce((p_payload->>'void')::boolean,false) then
   return public.save_supplier_bill_without_quotation(p_payload,p_user);
 end if;
 if v_quote is not null then
   v_rate:=(v_quote->>'rate')::numeric;
   v_date:=(v_quote->>'date')::date;
   if p_payload->>'currency' is distinct from 'ARS' or v_rate is null or v_rate<=0 or v_rate>1e9
     or v_rate::text in ('NaN','Infinity','-Infinity') or v_date is null
     or to_char(v_date,'YYYY-MM-DD') is distinct from v_quote->>'date'
     or jsonb_typeof(v_quote->'source') is distinct from 'string'
     or length(trim(v_quote->>'source')) not between 1 and 300 then
     raise exception 'Cotización inválida: indicá fecha, referencia y tasa; la deuda es en pesos';
   end if;
 end if;
 for v_line in select value from jsonb_array_elements(p_payload->'lines') loop
   v_usd:=(v_line->>'referenceUsd')::numeric;
   if v_usd is not null then
     v_references:=v_references+1;
     if v_quote is null or v_usd<0 or v_usd>1e12 or v_usd::text in ('NaN','Infinity','-Infinity')
       or (v_line->>'unitPrice')::numeric is distinct from round(v_usd*v_rate,2) then
       raise exception 'El precio en pesos no coincide con la referencia USD y la cotización';
     end if;
   end if;
 end loop;
 if v_quote is not null and v_references=0 then raise exception 'Falta precio de referencia USD'; end if;
 v_id:=public.save_supplier_bill_without_quotation(p_payload,p_user);
 update supplier_bills set quotation=v_quote where id=v_id;
 update supplier_bill_lines l set reference_usd=(x.value->>'referenceUsd')::numeric
 from jsonb_array_elements(p_payload->'lines') x
 where l.bill_id=v_id and l.receipt_item_id=(x.value->>'receiptItemId')::uuid;
 update supplier_bill_events e set after_data=to_jsonb(b)||jsonb_build_object('lines',
   (select jsonb_agg(to_jsonb(l)) from supplier_bill_lines l where l.bill_id=v_id))
 from supplier_bills b where b.id=v_id and e.request_id=(p_payload->>'requestId')::uuid;
 return v_id;
end; $$;
revoke all on function public.save_supplier_bill(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_supplier_bill(jsonb,uuid) to service_role;
commit;
