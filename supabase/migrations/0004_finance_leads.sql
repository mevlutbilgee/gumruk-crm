-- Potansiyel müşteri takip alanları ("Potansiyel Müşteriler" Excel düzeni) ve
-- cari hesap: kesilen faturalar + gelen ödemeler (tahsilatlar).

-- ---------- Adaylar ----------
alter table leads
  add column if not exists lead_code          text,
  add column if not exists district           text,
  add column if not exists follow_status      text default 'Takipte',
  add column if not exists planning           text,
  add column if not exists reference          text,
  add column if not exists last_contact_date  date,
  add column if not exists last_meeting_date  date,
  -- {"capacityReport":true,"imports":true,"exports":false,"hasDiib":…,"hasTurquality":…,"ownIncentives":…,"hasBroker":…}
  add column if not exists profile            jsonb not null default '{}'::jsonb;
create unique index if not exists leads_lead_code_key on leads (lead_code) where lead_code is not null;

-- ---------- Müşteri diğer adları (fatura/tahsilat eşleştirme) ----------
alter table customers add column if not exists aliases text[] not null default '{}';

-- ---------- Faturalar ----------
create table if not exists invoices (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null default 'invoice' check (kind in ('invoice', 'opening')),
  customer_id   uuid references customers(id) on delete set null,
  buyer_name    text not null,
  invoice_no    text not null default '',
  invoice_date  date not null,
  created_date  date,
  scenario      text,
  amount        numeric(14,2) not null,
  note          text,
  created_at    timestamptz not null default now()
);
create unique index if not exists invoices_no_key on invoices (invoice_no) where invoice_no <> '';
create index if not exists invoices_customer_idx on invoices (customer_id, invoice_date);

-- ---------- Tahsilatlar ----------
create table if not exists receipts (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid references customers(id) on delete set null,
  payer_name    text not null,
  amount        numeric(14,2) not null check (amount > 0),
  date          date not null,
  account       text,
  note          text,
  created_at    timestamptz not null default now()
);
create index if not exists receipts_customer_idx on receipts (customer_id, date);

alter table invoices enable row level security;
alter table receipts enable row level security;
create policy "invoices read"   on invoices for select using (has_perm('payments.view'));
create policy "invoices manage" on invoices for all using (has_perm('payments.edit')) with check (has_perm('payments.edit'));
create policy "receipts read"   on receipts for select using (has_perm('payments.view'));
create policy "receipts manage" on receipts for all using (has_perm('payments.edit')) with check (has_perm('payments.edit'));

-- Müşteriye bağlı carilerin bakiyesi (eşleşmemiş kayıtlar uygulamada alıcı adına göre gruplanır)
create or replace view v_customer_balances as
select c.id as customer_id, c.company_name,
       coalesce(i.total, 0) as invoice_total,
       coalesce(r.total, 0) as receipt_total,
       coalesce(i.total, 0) - coalesce(r.total, 0) as balance
from customers c
left join (select customer_id, sum(amount) total from invoices group by customer_id) i on i.customer_id = c.id
left join (select customer_id, sum(amount) total from receipts group by customer_id) r on r.customer_id = c.id;
