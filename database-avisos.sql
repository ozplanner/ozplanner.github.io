-- OZ PLANNER | Avisos diários por e-mail (Google Apps Script).
-- O script do Google chama oz_digest(token). Só quem tem o token (guardado nas
-- Propriedades do script, nunca no GitHub) recebe os dados. No banco fica só o hash.

create table if not exists public.oz_digest_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.oz_digest_tokens enable row level security;
revoke all on public.oz_digest_tokens from anon, authenticated;

create or replace function public.oz_digest(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_result jsonb;
begin
  if p_token is null or char_length(p_token) < 40 then
    return null;
  end if;
  select t.owner_id into v_owner
  from public.oz_digest_tokens t
  where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if v_owner is null then
    return null;
  end if;
  select jsonb_build_object(
    'email', u.email,
    'data', w.data,
    'leads', coalesce((
      select jsonb_agg(jsonb_build_object('service', l.service, 'ref', l.ref_code, 'created_at', l.created_at, 'source', l.source) order by l.created_at desc)
      from public.oz_leads l where l.status = 'Novo'
    ), '[]'::jsonb)
  ) into v_result
  from public.oz_workspaces w
  join auth.users u on u.id = w.owner_id
  where w.owner_id = v_owner;
  return v_result;
end;
$$;
revoke all on function public.oz_digest(text) from public, anon, authenticated;
grant execute on function public.oz_digest(text) to anon;

-- Cadastro do token (só o hash SHA-256, gerado fora daqui):
-- insert into public.oz_digest_tokens (token_hash, owner_id)
-- select '<hash>', id from auth.users where email = '<seu gmail>';
