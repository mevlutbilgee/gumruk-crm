-- Toplu bilgilendirme e-postaları, şablonlar ve otomatik bildirim kuralları.
-- Gönderim: workers/payment-reminder → POST /send (her alıcıya ayrı e-posta, Resend).

alter table customers add column if not exists email_opt_out boolean not null default false;
alter table leads     add column if not exists email_opt_out boolean not null default false;

create table if not exists email_templates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  subject     text not null,
  body        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists email_campaigns (
  id               uuid primary key default gen_random_uuid(),
  subject          text not null,
  body             text not null,
  audience         text not null check (audience in ('customers', 'leads')),
  recipient_count  int not null default 0,
  sent_count       int not null default 0,
  failed_count     int not null default 0,
  status           text not null check (status in ('sent', 'simulated', 'partial', 'failed')),
  created_by       uuid references profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);

create table if not exists email_automations (
  id          text primary key check (id in ('payment_upcoming', 'payment_overdue', 'invoice_created', 'monthly_statement', 'welcome_customer')),
  enabled     boolean not null default false,
  days        int not null default 0,
  subject     text not null,
  body        text not null,
  enabled_at  timestamptz,
  last_run_at timestamptz
);
-- Aynı iş (ödeme, fatura, ay) için ikinci kez gönderimi engeller
create table if not exists email_automation_sent (
  automation_id text not null references email_automations(id) on delete cascade,
  job_key       text not null,
  sent_at       timestamptz not null default now(),
  primary key (automation_id, job_key)
);

-- E-posta kaydı: kişi bazlı satırlar, düz metin gövde, kampanya / kural bağlantısı
alter table email_log alter column html drop not null;
alter table email_log drop constraint if exists email_log_kind_check;
alter table email_log add constraint email_log_kind_check check (kind in ('digest','invite','test','reminder','campaign','automation'));
alter table email_log
  add column if not exists text          text,
  add column if not exists campaign_id   uuid references email_campaigns(id) on delete set null,
  add column if not exists automation_id text,
  add column if not exists entity_type   text check (entity_type in ('customer', 'lead')),
  add column if not exists entity_id     uuid;
create index if not exists email_log_entity_idx on email_log (entity_type, entity_id);

alter table email_templates       enable row level security;
alter table email_campaigns       enable row level security;
alter table email_automations     enable row level security;
alter table email_automation_sent enable row level security;
create policy "templates use"     on email_templates   for all using (has_perm('messages.send')) with check (has_perm('messages.send'));
create policy "campaigns read"    on email_campaigns   for select using (has_perm('messages.send'));
create policy "campaigns insert"  on email_campaigns   for insert with check (has_perm('messages.send'));
create policy "automations read"  on email_automations for select using (has_perm('messages.send') or has_perm('settings.manage'));
create policy "automations write" on email_automations for update using (has_perm('settings.manage'));
create policy "automation sent"   on email_automation_sent for select using (has_perm('settings.manage'));

-- Yeni yetki: müdür rolüne varsayılan olarak verilir (admin her zaman tüm yetkilere sahiptir)
update role_permissions set permissions = array_append(permissions, 'messages.send')
where role = 'manager' and not ('messages.send' = any(permissions));
