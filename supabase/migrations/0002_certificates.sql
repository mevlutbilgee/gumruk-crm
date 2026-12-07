-- Sertifikalar: müşteri ve potansiyel müşterilerin sahip olduğu statü / belge kodları
-- (YYS, OI, IG, IA, DIIB, ISO9001, ISO14001, ISO27001, ISO22000, CE, TSE, HELAL — bkz. src/lib/constants.ts)
alter table public.customers add column if not exists certificates text[] not null default '{}';
alter table public.leads     add column if not exists certificates text[] not null default '{}';

-- "Bu sertifikaya kimler sahip?" sorguları için GIN indeksleri
create index if not exists customers_certificates_idx on public.customers using gin (certificates);
create index if not exists leads_certificates_idx     on public.leads     using gin (certificates);

-- Raporlar → Sertifika Analizi için özet görünüm
create or replace view public.v_certificate_holders with (security_invoker = true) as
  select unnest(c.certificates) as certificate, 'customer'::text as kind, c.id, c.company_name, c.city, c.sector
    from public.customers c
  union all
  select unnest(l.certificates), 'lead', l.id, l.company_name, l.city, l.sector
    from public.leads l
   where l.converted_customer_id is null;
