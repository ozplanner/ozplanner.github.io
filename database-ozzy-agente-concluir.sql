-- OZZY | Agente no Claude Code conclui uma tarefa e acrescenta texto às notas
-- (usado quando o /ozzy termina um orçamento pedido pelo Telegram).
-- Mesmo token dos avisos. Só mexe em status/notas de UMA tarefa pelo id.

create or replace function public.oz_agent_finish_task(p_token text, p_id text, p_notes text default '', p_status text default 'Concluído')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_tasks jsonb;
  v_idx int;
  v_task jsonb;
begin
  if p_token is null or char_length(p_token) < 40 then raise exception 'token inválido'; end if;
  select t.owner_id into v_owner from public.oz_digest_tokens t
  where t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
  if v_owner is null then raise exception 'token inválido'; end if;
  if p_status not in ('A fazer', 'Em andamento', 'Aguardando aprovação', 'Concluído') then raise exception 'status inválido'; end if;
  if char_length(coalesce(p_notes, '')) > 6000 then raise exception 'notas grandes demais'; end if;

  select coalesce(w.data->'tasks', '[]'::jsonb) into v_tasks from public.oz_workspaces w where w.owner_id = v_owner for update;
  select (e.ord - 1)::int, e.val into v_idx, v_task
  from jsonb_array_elements(v_tasks) with ordinality as e(val, ord)
  where e.val->>'id' = p_id limit 1;
  if v_idx is null then raise exception 'tarefa não encontrada'; end if;

  v_task := v_task || jsonb_build_object(
    'status', p_status,
    'notes', concat_ws(E'\n\n', nullif(v_task->>'notes', ''), nullif(p_notes, '')),
    'completedAt', case when p_status = 'Concluído' then to_jsonb(now()) else v_task->'completedAt' end
  );
  update public.oz_workspaces w
  set data = jsonb_set(w.data, array['tasks', v_idx::text], v_task), updated_at = now()
  where w.owner_id = v_owner;
  return jsonb_build_object('id', p_id, 'status', p_status);
end;
$$;
revoke all on function public.oz_agent_finish_task(text, text, text, text) from public, anon, authenticated;
grant execute on function public.oz_agent_finish_task(text, text, text, text) to anon;
