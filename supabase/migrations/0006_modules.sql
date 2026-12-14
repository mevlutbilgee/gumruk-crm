-- ===========================================================================
-- v10 modülleri: kişiler (iş geçmişi), takvim & hatırlatıcılar, yapılacak alt
-- maddeleri, çalışma notları, dosyalar, teklif & sözleşme, kartvizitler,
-- iş takibi (ERP), kullanıcıya özel yetkiler, duygu/sosyal medya/konum alanları.
-- Uygulama: supabase db push  (veya SQL Editor'e yapıştırın)
-- ===========================================================================

-- ---------- Kullanıcıya özel yetki (boşsa rol yetkileri geçerli) ----------
alter table profiles add column if not exists permissions text[];

create or replace function has_perm(p text) returns boolean language sql stable security definer as $$
  select coalesce(
    (select current_role_name() = 'admin')
    or (select p = any(pr.permissions) from profiles pr where pr.id = auth.uid() and pr.active and pr.permissions is not null)
    or (
      (select pr.permissions is null from profiles pr where pr.id = auth.uid())
      and exists (select 1 from role_permissions rp where rp.role = current_role_name() and p = any(rp.permissions))
    ),
    false)
$$;

-- ---------- Müşteri / aday ek alanları ----------
create type mood as enum ('positive', 'neutral', 'angry');

alter table customers
  add column if not exists mood      mood,
  add column if not exists social    jsonb not null default '{}'::jsonb,   -- {linkedin, instagram, facebook, x}
  add column if not exists lat       double precision,
  add column if not exists lng       double precision;
alter table leads
  add column if not exists mood      mood,
  add column if not exists social    jsonb not null default '{}'::jsonb,
  add column if not exists lat       double precision,
  add column if not exists lng       double precision,
  add column if not exists address   text,
  add column if not exists website   text;

-- ---------- Yapılacaklar: alt maddeler ve hatırlatma saati ----------
alter table tasks
  add column if not exists checklist jsonb not null default '[]'::jsonb,  -- [{id, text, done}]
  add column if not exists remind_at timestamptz;

-- Kayıt bağlantısı (müşteri / aday / kişi / iş / not) için ortak tür
create type entity_type as enum ('customer', 'lead', 'contact', 'job', 'note');

-- ---------- Kişiler ----------
create type contact_kind as enum ('employee', 'individual', 'partner', 'other');
create table contacts (
  id            uuid primary key default gen_random_uuid(),
  first_name    text not null,
  last_name     text not null default '',
  kind          contact_kind not null default 'employee',
  email         text,
  phone         text,
  phone2        text,
  city          text,
  district      text,
  address       text,
  birthday      date,
  mood          mood,
  social        jsonb not null default '{}'::jsonb,
  tags          text[] not null default '{}',
  notes         text,
  owner_id      uuid references profiles(id) on delete set null,
  email_opt_out boolean not null default false,
  card_id       uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index contacts_name_idx on contacts (lower(first_name || ' ' || last_name));

-- İş geçmişi: kişi firma değiştirdiğinde eski kayıt kapanır, yenisi açılır
create table employments (
  id           uuid primary key default gen_random_uuid(),
  contact_id   uuid not null references contacts(id) on delete cascade,
  entity_type  entity_type check (entity_type in ('customer', 'lead')),
  entity_id    uuid,
  company_name text not null,
  title        text,
  start_date   date,
  end_date     date,
  current      boolean not null default true
);
create index employments_contact_idx on employments (contact_id);
create index employments_entity_idx  on employments (entity_type, entity_id);

-- ---------- Takvim ----------
create type event_kind as enum ('meeting', 'call', 'visit', 'reminder', 'deadline', 'other');
create table events (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  kind           event_kind not null default 'meeting',
  date           date not null,
  time           time,
  duration       int,                  -- dakika
  location       text,
  description    text,
  user_ids       uuid[] not null default '{}',
  related_type   entity_type,
  related_id     uuid,
  remind_before  int,                  -- dakika
  reminded_for   uuid[] not null default '{}',
  done           boolean not null default false,
  created_by     uuid references profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);
create index events_date_idx on events (date);
create index events_related_idx on events (related_type, related_id);

-- ---------- Çalışma notları ----------
create table work_notes (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  category     text not null,
  body         text not null default '',
  tags         text[] not null default '{}',
  pinned       boolean not null default false,
  related_type entity_type,
  related_id   uuid,
  created_by   uuid references profiles(id) on delete set null,
  updated_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Seçim listeleri (iş türleri, not kategorileri)
create table app_lists (
  key    text primary key,              -- 'jobTypes' | 'noteCategories'
  items  text[] not null default '{}'
);

-- ---------- Dosyalar (içerik Supabase Storage 'crm-files' kovasında) ----------
create type file_folder as enum ('general', 'brochure', 'card', 'document', 'photo');
create table files (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  mime         text not null,
  size         bigint not null,
  storage_path text not null,           -- crm-files/<id>
  owner_type   entity_type,
  owner_id     uuid,
  folder       file_folder not null default 'general',
  description  text,
  created_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index files_owner_idx on files (owner_type, owner_id);

-- ---------- Teklif & sözleşme ----------
create type doc_kind   as enum ('proposal', 'contract');
create type doc_status as enum ('draft', 'sent', 'accepted', 'rejected', 'signed', 'cancelled', 'expired');
create table doc_templates (
  id         uuid primary key default gen_random_uuid(),
  kind       doc_kind not null,
  name       text not null,
  title      text not null default '',
  body       text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table documents (
  id           uuid primary key default gen_random_uuid(),
  kind         doc_kind not null,
  number       text not null unique,     -- TKL-2026-0001 / SZL-2026-0001
  title        text not null,
  related_type entity_type,
  related_id   uuid,
  party_name   text not null,
  template_id  uuid references doc_templates(id) on delete set null,
  body         text not null default '',
  lines        jsonb not null default '[]'::jsonb,   -- [{id, packageId, description, quantity, unitPrice, discount}]
  vat_rate     numeric(5,2) not null default 20,
  currency     text not null default 'TRY',
  issue_date   date not null default current_date,
  valid_until  date,
  status       doc_status not null default 'draft',
  sent_at      timestamptz,
  owner_id     uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index documents_related_idx on documents (related_type, related_id);

-- ---------- Kartvizitler ----------
create table business_cards (
  id         uuid primary key default gen_random_uuid(),
  file_ids   uuid[] not null default '{}',
  full_name  text not null default '',
  company    text,
  title      text,
  phone      text,
  email      text,
  website    text,
  address    text,
  raw_text   text,
  notes      text,
  contact_id uuid references contacts(id) on delete set null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table contacts add constraint contacts_card_fk foreign key (card_id) references business_cards(id) on delete set null;

-- ---------- İş takibi ----------
create type job_status as enum ('new', 'in_progress', 'waiting', 'done', 'cancelled');
create table jobs (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique,     -- İŞ-0001
  title        text not null,
  type         text not null,
  related_type entity_type,
  related_id   uuid,
  status       job_status not null default 'new',
  priority     task_priority not null default 'medium',
  owner_id     uuid references profiles(id) on delete set null,
  member_ids   uuid[] not null default '{}',
  start_date   date,
  due_date     date,
  fields       jsonb not null default '{}'::jsonb,  -- işe özel alanlar (belge no, tutar…)
  description  text,
  created_by   uuid references profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create table job_steps (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references jobs(id) on delete cascade,
  position    int not null default 0,
  title       text not null,
  assignee_id uuid references profiles(id) on delete set null,
  due_date    date,
  done        boolean not null default false,
  done_at     timestamptz,
  note        text
);
create index job_steps_assignee_idx on job_steps (assignee_id) where not done;
create table job_comments (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid not null references jobs(id) on delete cascade,
  user_id    uuid references profiles(id) on delete set null,
  text       text not null,
  created_at timestamptz not null default now()
);

-- ---------- updated_at tetikleyicileri ----------
create trigger contacts_touch   before update on contacts      for each row execute function touch_updated_at();
create trigger notes_touch      before update on work_notes    for each row execute function touch_updated_at();
create trigger templates_touch  before update on doc_templates for each row execute function touch_updated_at();
create trigger documents_touch  before update on documents     for each row execute function touch_updated_at();
create trigger jobs_touch       before update on jobs          for each row execute function touch_updated_at();

-- ---------- RLS ----------
alter table contacts       enable row level security;
alter table employments    enable row level security;
alter table events         enable row level security;
alter table work_notes     enable row level security;
alter table app_lists      enable row level security;
alter table files          enable row level security;
alter table doc_templates  enable row level security;
alter table documents      enable row level security;
alter table business_cards enable row level security;
alter table jobs           enable row level security;
alter table job_steps      enable row level security;
alter table job_comments   enable row level security;

create policy "contacts read"   on contacts    for select using (has_perm('contacts.view'));
create policy "contacts write"  on contacts    for all using (has_perm('contacts.manage')) with check (has_perm('contacts.manage'));
create policy "employ read"     on employments for select using (has_perm('contacts.view'));
create policy "employ write"    on employments for all using (has_perm('contacts.manage')) with check (has_perm('contacts.manage'));

-- Takvim: herkes kendi etkinliklerini görür; calendar.view olan tüm ekibi görür
create policy "events read"  on events for select using (has_perm('calendar.view') or auth.uid() = any(user_ids));
create policy "events write" on events for all using (has_perm('calendar.manage')) with check (has_perm('calendar.manage'));
-- Hatırlatmayı kapatma (reminded_for) atanan kişi tarafından da yapılabilir
create policy "events dismiss" on events for update using (auth.uid() = any(user_ids));

create policy "notes read"  on work_notes for select using (has_perm('notes.view'));
create policy "notes write" on work_notes for all using (has_perm('notes.manage')) with check (has_perm('notes.manage'));
create policy "lists read"  on app_lists for select using (auth.uid() is not null);
create policy "lists write" on app_lists for all using (has_perm('jobs.manage') or has_perm('notes.manage')) with check (has_perm('jobs.manage') or has_perm('notes.manage'));

create policy "files read"  on files for select using (has_perm('files.view'));
create policy "files write" on files for all using (has_perm('files.manage')) with check (has_perm('files.manage'));

create policy "templates read"  on doc_templates for select using (has_perm('documents.view'));
create policy "templates write" on doc_templates for all using (has_perm('documents.manage')) with check (has_perm('documents.manage'));
create policy "documents read"  on documents for select using (has_perm('documents.view'));
create policy "documents write" on documents for all using (has_perm('documents.manage')) with check (has_perm('documents.manage'));

create policy "cards read"  on business_cards for select using (has_perm('cards.manage') or has_perm('contacts.view'));
create policy "cards write" on business_cards for all using (has_perm('cards.manage')) with check (has_perm('cards.manage'));

-- İş takibi: jobs.view görür; sorumlu/ekip üyesi kendi işini her durumda görür ve adımlarını işaretler
create policy "jobs read"  on jobs for select using (has_perm('jobs.view') or auth.uid() = owner_id or auth.uid() = any(member_ids));
create policy "jobs write" on jobs for all using (has_perm('jobs.manage')) with check (has_perm('jobs.manage'));
create policy "steps read" on job_steps for select using (
  has_perm('jobs.view') or assignee_id = auth.uid()
  or exists (select 1 from jobs j where j.id = job_id and (j.owner_id = auth.uid() or auth.uid() = any(j.member_ids))));
create policy "steps write" on job_steps for all using (has_perm('jobs.manage')) with check (has_perm('jobs.manage'));
create policy "steps toggle" on job_steps for update using (
  assignee_id = auth.uid() or exists (select 1 from jobs j where j.id = job_id and (j.owner_id = auth.uid() or auth.uid() = any(j.member_ids))));
create policy "comments read"  on job_comments for select using (exists (select 1 from jobs j where j.id = job_id));
create policy "comments add"   on job_comments for insert with check (user_id = auth.uid() and exists (select 1 from jobs j where j.id = job_id));
create policy "comments del"   on job_comments for delete using (user_id = auth.uid() or has_perm('jobs.manage'));

-- ---------- Storage ----------
-- Supabase panelinde 'crm-files' adında ÖZEL (public olmayan) bir kova oluşturun, sonra:
-- insert into storage.buckets (id, name, public) values ('crm-files', 'crm-files', false) on conflict do nothing;
create policy "crm files read"   on storage.objects for select using (bucket_id = 'crm-files' and has_perm('files.view'));
create policy "crm files write"  on storage.objects for insert with check (bucket_id = 'crm-files' and has_perm('files.manage'));
create policy "crm files delete" on storage.objects for delete using (bucket_id = 'crm-files' and has_perm('files.manage'));

-- ---------- Yeni modül yetkileri: mevcut rollere ekle ----------
update role_permissions set permissions = (select array(select distinct unnest(permissions || array[
  'contacts.view','contacts.manage','cards.manage','calendar.view','calendar.manage','jobs.view','jobs.manage',
  'documents.view','documents.manage','files.view','files.manage','notes.view','notes.manage','routes.view'])))
  where role in ('manager', 'sales');
update role_permissions set permissions = (select array(select distinct unnest(permissions || array[
  'contacts.view','calendar.view','calendar.manage','jobs.view','documents.view','files.view','notes.view'])))
  where role = 'accounting';
update role_permissions set permissions = (select array(select distinct unnest(permissions || array[
  'contacts.view','calendar.view','jobs.view','documents.view','files.view','notes.view'])))
  where role = 'viewer';

insert into app_lists (key, items) values
  ('jobTypes', array['DİİB','Yatırım Teşvik','Turquality','YYS (AEO)','Dahilde İşleme Kapatma','Danışmanlık','Diğer']),
  ('noteCategories', array['Mevzuat','Yatırım Teşvik','DİİB','Gümrük İşlemleri','Toplantı Notu','Genel'])
on conflict (key) do nothing;
