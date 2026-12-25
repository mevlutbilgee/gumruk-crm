-- Adaylarda VKN: bakanlık sertifika listeleriyle eşleştirme anahtarı
alter table public.leads add column if not exists tax_number text;
alter table public.leads add column if not exists tax_office text;
create index if not exists leads_tax_number_idx on public.leads (tax_number);
