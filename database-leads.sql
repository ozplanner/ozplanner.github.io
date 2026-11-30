-- OZ PLANNER | Leads vindos do site (cliques nos botões de WhatsApp).
-- Execute uma vez no SQL Editor do Supabase, depois do database.sql.
-- O site (visitante anônimo) só consegue INSERIR um clique, com campos limitados.
-- Só e-mails autorizados (oz_email_allowed) conseguem ler, editar ou apagar.

create table if not exists public.oz_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  ref_code text not null check (ref_code ~ '^[A-Z0-9]{4,8}$'),
  service text not null check (char_length(service) between 1 and 240),
  section text check (char_length(section) <= 60),
  source text check (char_length(source) <= 60),
  referrer text check (char_length(referrer) <= 300),
  page_url text check (char_length(page_url) <= 300),
  device text check (char_length(device) <= 20),
  status text not null default 'Novo' check (status in ('Novo','Em conversa','Virou oportunidade','Descartado')),
  name text check (char_length(name) <= 110),
  phone text check (char_length(phone) <= 40),
  notes text check (char_length(notes) <= 2000),
  opportunity_id text
);
create index if not exists oz_leads_created_idx on public.oz_leads (created_at desc);

alter table public.oz_leads enable row level security;
revoke all on public.oz_leads from anon, authenticated;

-- Visitante do site: só insere, e só estas colunas.
grant insert (ref_code, service, section, source, referrer, page_url, device) on public.oz_leads to anon;
drop policy if exists "oz_leads_anon_insert" on public.oz_leads;
create policy "oz_leads_anon_insert" on public.oz_leads
for insert to anon with check (status = 'Novo' and name is null and phone is null and notes is null and opportunity_id is null);

-- Você (e-mail autorizado): lê, atualiza e apaga.
grant select, update, delete on public.oz_leads to authenticated;
drop policy if exists "oz_leads_owner_select" on public.oz_leads;
create policy "oz_leads_owner_select" on public.oz_leads
for select to authenticated using ((select public.oz_email_allowed()));
drop policy if exists "oz_leads_owner_update" on public.oz_leads;
create policy "oz_leads_owner_update" on public.oz_leads
for update to authenticated using ((select public.oz_email_allowed())) with check ((select public.oz_email_allowed()));
drop policy if exists "oz_leads_owner_delete" on public.oz_leads;
create policy "oz_leads_owner_delete" on public.oz_leads
for delete to authenticated using ((select public.oz_email_allowed()));
