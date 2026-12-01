-- OZZY | Agente no Claude Code adiciona tarefas e compromissos.
-- Usa o mesmo token dos avisos (oz_digest_tokens; no banco fica só o hash).
-- Só ACRESCENTA itens; não apaga nem altera o que já existe.

create or replace function public.oz_agent_add(p_token text, p_tasks jsonb default '[]'::jsonb, p_events jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_tasks jsonb := coalesce(p_tasks, '[]'::jsonb);
  v_events jsonb := coalesce(p_events, '[]'::jsonb);
  v_item jsonb;
begin
  if p_token is null or char_length(p_token) < 40 then
    raise exception 'token inválido';
  end if;
  select t.owner_id into v_owner
  from public.oz_digest_tokens t
  where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if v_owner is null then
    raise exception 'token inválido';
  end if;
  if jsonb_typeof(v_tasks) <> 'array' or jsonb_typeof(v_events) <> 'array'
     or jsonb_array_length(v_tasks) + jsonb_array_length(v_events) > 30 then
    raise exception 'formato inválido';
  end if;
  for v_item in select * from jsonb_array_elements(v_tasks || v_events) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item->'id') <> 'string'
       or jsonb_typeof(v_item->'title') <> 'string' or char_length(v_item->>'title') > 200 then
      raise exception 'item inválido';
    end if;
  end loop;

  update public.oz_workspaces w
  set data = jsonb_set(
               jsonb_set(w.data, '{tasks}', coalesce(w.data->'tasks', '[]'::jsonb) || v_tasks),
               '{events}', coalesce(w.data->'events', '[]'::jsonb) || v_events),
      updated_at = now()
  where w.owner_id = v_owner;

  return jsonb_build_object('tasks', jsonb_array_length(v_tasks), 'events', jsonb_array_length(v_events));
end;
$$;
revoke all on function public.oz_agent_add(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.oz_agent_add(text, jsonb, jsonb) to anon;
