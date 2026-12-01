// OZZY — bot do Telegram (Supabase Edge Function, Deno). Sem IA, sem custo.
// Mensagem livre -> tarefa/compromisso no Ozzy. Comandos: /hoje, /semana, /desfazer, /ajuda.
// Segredo: TELEGRAM_BOT_TOKEN. Ligar: abrir .../functions/v1/ozzy-telegram?setup=1 uma vez.
// Segurança: o Telegram manda um cabeçalho secreto (derivado do token) e só o 1º chat que falar com o bot fica ligado.
// "Verify JWT" desta função fica DESLIGADO (o Telegram não manda login do Supabase).

import { createClient } from "npm:@supabase/supabase-js@2";
import { parseMessage, fmtDate, todayRecife, type Client } from "./parse.ts";
import { commercialUpdate, commercialUndo } from "./commercial.ts";
import { isClientMessage, parseClientMessage, upsertClient, clientUndo } from "./clientes.ts";

const TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "";
const SELF_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/ozzy-telegram`;
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const TASK_TYPES = ["Programar postagem", "Reels", "Story", "Carrossel", "Arte estática", "Vídeo", "Roteiro", "Gravação", "Motion", "Reunião", "Outro"];
const EVENT_TYPES = ["Gravação", "Reunião", "Entrega", "Cobertura", "Outro"];
const esc = (s: string) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const isoOf = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

async function secretOf(token: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ozzy:" + token));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function tg(method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}
const say = (chat: number, text: string) => tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true });

async function loadWorkspace() {
  const { data: tok } = await db.from("oz_digest_tokens").select("owner_id").order("created_at", { ascending: true }).limit(1).maybeSingle();
  if (!tok) throw new Error("sem dono");
  const { data: w, error } = await db.from("oz_workspaces").select("owner_id,data").eq("owner_id", tok.owner_id).single();
  if (error) throw error;
  return w as { owner_id: string; data: any };
}
async function saveWorkspace(owner: string, data: unknown) {
  const { error } = await db.from("oz_workspaces").update({ data, updated_at: new Date().toISOString() }).eq("owner_id", owner);
  if (error) throw error;
}

// A empresa escrita na mensagem ("Empresa: Komunica", "(sozza)") manda; sem ela, vale a empresa do cliente; senão, Sōzza.
function companyId(data: any, hint: string, client?: any) {
  if (!hint && client?.companyId) return client.companyId;
  const comps = data.companies || [];
  const want = hint || "sozza";
  const c = comps.find((c: any) => c.id === want || c.name.toLowerCase().replace("ō", "o").includes(want.slice(0, 4)));
  return (c || comps[0] || { id: "sozza" }).id;
}

function agenda(data: any, days: number) {
  const today = todayRecife();
  const t0 = isoOf(today), tN = isoOf(new Date(today.getTime() + days * 86400_000));
  const clientName = (id: string) => (data.clients || []).find((c: any) => c.id === id)?.name || "";
  const open = (data.tasks || []).filter((t: any) => t.status !== "Concluído" && t.due);
  const late = open.filter((t: any) => t.due < t0).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const next = open.filter((t: any) => t.due >= t0 && t.due <= tN).sort((a: any, b: any) => a.due.localeCompare(b.due));
  const evs = (data.events || []).filter((e: any) => e.date >= t0 && e.date <= tN).sort((a: any, b: any) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  const line = (t: any) => `• ${esc(t.title)}${clientName(t.clientId) ? " · " + esc(clientName(t.clientId)) : ""}${t.priority === "Alta" ? " 🔴" : ""}`;
  const out: string[] = [];
  if (late.length) out.push("<b>⚠️ Atrasadas</b>", ...late.map((t: any) => `${line(t)} (venceu ${fmtDate(t.due)})`), "");
  const byDay: Record<string, string[]> = {};
  next.forEach((t: any) => (byDay[t.due] ||= []).push(line(t)));
  evs.forEach((e: any) => (byDay[e.date] ||= []).push(`• 🕒 ${e.time ? e.time + " " : ""}${esc(e.title)}`));
  Object.keys(byDay).sort().forEach((d) => out.push(`<b>${d === t0 ? "Hoje" : fmtDate(d)}</b>`, ...byDay[d], ""));
  return out.length ? out.join("\n").trim() : (days <= 1 ? "✅ Nada para hoje e nada atrasado." : "✅ Semana livre: nada com prazo nos próximos 7 dias.");
}

function commercialReply(cr: NonNullable<ReturnType<typeof commercialUpdate>>) {
  const items = cr.items.map((i) => `• ${esc(i.name)}${i.created ? "" : ` <i>(${esc(i.prev || "")} → ${esc(cr.stage)})</i>`}`).join("\n");
  const done = cr.doneTasks.length ? `\n\n☑️ Concluí ${cr.doneTasks.length === 1 ? "o lembrete" : "os lembretes"}:\n${cr.doneTasks.map((t) => `• ${esc(t.title)}`).join("\n")}` : "";
  const follow = cr.stage === "Proposta enviada" && cr.items.some((i) => i.created) ? "\n📅 Retorno marcado para daqui a 3 dias (aparece no e-mail)." : "";
  const svc = cr.service ? `\n🧾 ${esc(cr.service)}` : "";
  const cli = cr.clients.length ? `\n\n👤 ${cr.clients.map((c) => `${c.created ? "Cadastrei em Clientes" : "Já está em Clientes"}: <b>${esc(c.name)}</b> (${c.kind}${c.kind === "Temporário" ? ", sai 5 dias depois da entrega" : ""})`).join("\n👤 ")}\n<i>Para mudar o tipo: diga "recorrente" ou "mensal" junto, ou edite a ficha no Ozzy.</i>` : "";
  return `💼 <b>Comercial: ${esc(cr.stage)}</b>\n${items}${svc}${follow}${cli}${done}\n\n<i>Errado? /desfazer</i>`;
}

const HELP = `Me manda a tarefa do jeito que você falaria:
• <i>amanhã finalizar roteiro da Avvistare</i>
• <i>sexta 15h gravação na WR</i> (com hora vira compromisso)
• <i>dia 10 cobrar orçamento da Raquel urgente</i>
• <i>postar carrossel da Sōzza hoje</i>

Datas: hoje, amanhã, sexta, dia 10, 10/12, 5 de janeiro, semana que vem.
"urgente" ou "importante" = prioridade alta (avisa na véspera).

💡 <b>Referência:</b> mande o link (Instagram, TikTok…) e, se quiser, uma frase. Eu guardo como atividade e te lembro.
📌 <b>Orçamento pronto:</b> cole o orçamento e diga quando lembrar, ex.: <i>me lembra de enviar pra Raquel amanhã às 10h</i> + o orçamento.
👤 <b>Cliente novo:</b> comece com "novo cliente" e mande os dados, um por linha ou separados por vírgula:
<i>novo cliente: Clínica Sorriso
empresa: Komunica
whatsapp: 81 99999-0000
serviços: 8 reels por mês
tipo: recorrente</i>
(tipo: recorrente fica na lista; temporário sai 5 dias depois da entrega)
🏢 <b>Empresa:</b> escreva "empresa: Komunica" ou "empresa: Sōzza" em qualquer mensagem e ela vai pra lá.
💼 <b>Comercial:</b> me conta o que aconteceu e eu coloco no Kanban:
• <i>enviei o orçamento da Raquel e do Joab</i> → Proposta enviada
• <i>a Ótica Visão está em prospecção</i> → Novo contato
• <i>negociando com a WR</i> → Negociação
• <i>entrou cliente novo: Padaria Central</i> → Fechado

/hoje · o que vence hoje e o que está atrasado
/semana · próximos 7 dias
/desfazer · apaga a última que eu anotei`;

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (!TOKEN) return new Response("Falta o segredo TELEGRAM_BOT_TOKEN.", { status: 500 });
  const secret = await secretOf(TOKEN);

  // Ligar o webhook (abrir uma vez no navegador)
  if (req.method === "GET" && url.searchParams.get("setup") === "1") {
    const r = await tg("setWebhook", { url: SELF_URL, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
    const me = await tg("getMe", {});
    return new Response(r.ok ? `Pronto! Webhook ligado. Agora mande uma mensagem para @${me.result?.username} no Telegram.` : `Erro: ${JSON.stringify(r)}`,
      { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (req.method !== "POST") return new Response("ok");

  // Aviso vindo do agente /ozzy (Claude Code): manda texto pro Telegram ligado. Autenticado pelo token dos avisos.
  const ozTok = req.headers.get("x-ozzy-token");
  if (ozTok) {
    const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ozTok));
    const hash = [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const { data: ok } = await db.from("oz_digest_tokens").select("owner_id").eq("token_hash", hash).maybeSingle();
    if (!ok) return new Response("forbidden", { status: 403 });
    const w = await loadWorkspace();
    const chatId = w.data?.settings?.telegram?.chatId;
    const body = await req.json().catch(() => ({}));
    // O agente também pode lançar avisos comerciais: { action: "comercial", text: "enviei o orçamento da Raquel" }
    // Agente: cadastra/atualiza clientes em lote. { action: "clientes", clients: [{ name, company, contact, services, kind, notes }] }
    if (body.action === "clientes") {
      const data = w.data || {};
      const list = Array.isArray(body.clients) ? body.clients.slice(0, 60) : [];
      const out = list.filter((c: any) => String(c?.name || "").trim()).map((c: any) => {
        const hint = /komunica/i.test(String(c.company || "")) ? "komunica" : "sozza";
        const kind = c.kind === "Temporário" ? "Temporário" : c.kind === "Recorrente" ? "Recorrente" : "";
        const r = upsertClient(data, { name: String(c.name).trim().slice(0, 110), companyHint: hint, contact: String(c.contact || "").slice(0, 160),
          services: String(c.services || "").slice(0, 160), kind, contract: String(c.contract || ""), notes: c.notes ? [String(c.notes).slice(0, 500)] : [] },
          companyId(data, hint), () => crypto.randomUUID());
        return { id: r.id, name: r.name, empresa: r.companyId, tipo: r.kind, criado: r.created, mudou: r.changed };
      });
      await saveWorkspace(w.owner_id, data);
      return new Response(JSON.stringify({ ok: true, clientes: out }), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    // Agente: corrige uma tarefa (só título, empresa, cliente, prioridade, prazo). { action: "editar-tarefa", id, patch: {...} }
    if (body.action === "editar-tarefa") {
      const data = w.data || {};
      const t = (data.tasks || []).find((x: any) => x.id === body.id);
      if (!t) return new Response(JSON.stringify({ ok: false, erro: "tarefa não encontrada" }), { status: 404 });
      const p = body.patch || {};
      if (typeof p.title === "string" && p.title.trim()) t.title = p.title.trim().slice(0, 140);
      if (typeof p.companyId === "string" && (data.companies || []).some((c: any) => c.id === p.companyId)) t.companyId = p.companyId;
      if (typeof p.clientId === "string") { const c = (data.clients || []).find((x: any) => x.id === p.clientId); t.clientId = c ? c.id : ""; if (c) t.companyId = c.companyId; }
      if (["Alta", "Normal", "Baixa"].includes(p.priority)) t.priority = p.priority;
      if (typeof p.due === "string" && /^(\d{4}-\d{2}-\d{2})?$/.test(p.due)) t.due = p.due;
      t.updatedAt = new Date().toISOString();
      await saveWorkspace(w.owner_id, data);
      return new Response(JSON.stringify({ ok: true, tarefa: { id: t.id, title: t.title, companyId: t.companyId, clientId: t.clientId, priority: t.priority, due: t.due } }), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    // Vigia do Drive (script do Google): apareceu pasta/arquivo em "Prontos"/"Finalizados" na pasta do cliente.
    // Move TODAS as tarefas abertas daquele tipo (vídeos ou cards) para "Aguardando aprovação", anexa o link e avisa no Telegram.
    // Pasta "Roteiros" com arquivo novo: move as tarefas de tipo Roteiro (area "roteiros").
    // { action: "drive-prontos", clientId, area: "videos"|"cards"|"roteiros"|"todos", folderName, folderUrl, novos }
    if (body.action === "drive-prontos") {
      const data = w.data || {};
      const c = (data.clients || []).find((x: any) => x.id === body.clientId);
      if (!c) return new Response(JSON.stringify({ ok: false, erro: "cliente não encontrado" }), { status: 404 });
      const AREA: Record<string, string[]> = {
        videos: ["Vídeo", "Reels", "Motion"],
        cards: ["Arte estática", "Carrossel", "Story"],
        roteiros: ["Roteiro"],
      };
      AREA.todos = [...AREA.videos, ...AREA.cards];
      const area = AREA[body.area] ? body.area : "todos";
      const nowIso = new Date().toISOString();
      const hoje = isoOf(todayRecife()).split("-").reverse().join("/");
      const folderName = String(body.folderName || "Prontos").slice(0, 120);
      const folderUrl = /^https:\/\/drive\.google\.com\//.test(String(body.folderUrl || "")) ? String(body.folderUrl) : "";
      const moved: string[] = [];
      for (const t of data.tasks || []) {
        if (t.clientId !== c.id || t.status === "Concluído" || t.status === "Aguardando aprovação" || !AREA[area].includes(t.type)) continue;
        t.status = "Aguardando aprovação";
        t.sentForApprovalAt = nowIso; t.updatedAt = nowIso; t.completedAt = null;
        if (folderUrl && !(t.attachments || []).some((a: any) => a.url === folderUrl)) (t.attachments ||= []).push({ name: `${folderName} (Drive)`, url: folderUrl });
        t.notes = `${t.notes ? t.notes + "\n" : ""}${hoje}: o Ozzy viu "${folderName}" no Drive e moveu para Aguardando aprovação.`;
        moved.push(t.title);
      }
      if (moved.length) await saveWorkspace(w.owner_id, data);
      const rotulo = area === "videos" ? "vídeo" : area === "cards" ? "card/arte" : area === "roteiros" ? "roteiro" : "vídeo ou card";
      const oque = typeof body.novos === "number" ? `${body.novos} arquivo(s) novo(s) em` : "Pasta nova:";
      const msg = `📁 <b>Drive · ${esc(c.name)}</b>\n${oque} <b>${esc(folderName)}</b>\n\n` +
        (moved.length
          ? `Movi para <b>Aguardando aprovação</b>:\n${moved.map((x) => `• ${esc(x)}`).join("\n")}\n\nAgora é só mandar pro cliente aprovar. 😉`
          : `Não achei tarefa aberta de ${rotulo} desse cliente, então não mexi em nada.`) +
        (folderUrl ? `\n\n🔗 <a href="${folderUrl}">Abrir pasta</a>` : "");
      if (chatId) await say(chatId, msg);
      return new Response(JSON.stringify({ ok: true, movidas: moved }), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    if (body.action === "desfazer-comercial") {
      const data = w.data || {};
      const last = data.settings?.telegram?.last;
      if (last?.kind !== "commercial") return new Response(JSON.stringify({ ok: false, erro: "o último registro não é comercial" }), { status: 409 });
      commercialUndo(data, last);
      delete data.settings.telegram.last;
      await saveWorkspace(w.owner_id, data);
      return new Response(JSON.stringify({ ok: true, desfeito: last.title }), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    if (body.action === "comercial") {
      const data = w.data || {};
      const cr = commercialUpdate(data, String(body.text || "").slice(0, 500), () => crypto.randomUUID());
      if (!cr) return new Response(JSON.stringify({ ok: false, erro: "não reconheci como aviso comercial" }), { status: 422, headers: { "Content-Type": "application/json" } });
      ((data.settings ||= {}).telegram ||= {}).last = cr.undo;
      await saveWorkspace(w.owner_id, data);
      if (chatId) await say(chatId, commercialReply(cr));
      return new Response(JSON.stringify({ ok: true, etapa: cr.stage, itens: cr.items, concluidas: cr.doneTasks }), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }
    if (!chatId) return new Response("telegram não ligado", { status: 409 });
    const txt = String(body.text || "").slice(0, 4000);
    if (!txt) return new Response("vazio", { status: 400 });
    const r = await tg("sendMessage", { chat_id: chatId, text: txt, parse_mode: body.html ? "HTML" : undefined, disable_web_page_preview: true });
    return new Response(r.ok ? "enviado" : JSON.stringify(r), { status: r.ok ? 200 : 502 });
  }

  if (req.headers.get("x-telegram-bot-api-secret-token") !== secret) return new Response("forbidden", { status: 403 });

  const upd = await req.json().catch(() => null);
  const msg = upd?.message;
  const chat: number | undefined = msg?.chat?.id;
  const text: string = (msg?.text || "").trim();
  if (!chat || !text) return new Response("ok");

  try {
    const w = await loadWorkspace();
    const data = w.data || {};
    data.settings ||= {};
    const tgset = (data.settings.telegram ||= {});

    // Só o primeiro chat que falar com o bot fica ligado ao Ozzy
    if (!tgset.chatId) {
      tgset.chatId = chat;
      await saveWorkspace(w.owner_id, data);
      await say(chat, `🔗 <b>Telegram conectado ao Ozzy!</b>\n\n${HELP}`);
      if (!text.startsWith("/")) { /* segue e anota a 1ª mensagem também */ } else return new Response("ok");
    } else if (tgset.chatId !== chat) {
      await say(chat, "Este bot é privado.");
      return new Response("ok");
    }

    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, "");
    if (cmd === "/start" || cmd === "/ajuda" || cmd === "/help") { await say(chat, HELP); return new Response("ok"); }
    if (cmd === "/hoje") { await say(chat, agenda(data, 0)); return new Response("ok"); }
    if (cmd === "/semana") { await say(chat, agenda(data, 7)); return new Response("ok"); }
    if (cmd === "/desfazer") {
      const last = tgset.last as any;
      if (!last) { await say(chat, "Não tem nada para desfazer."); return new Response("ok"); }
      if (last.kind === "commercial") {
        commercialUndo(data, last);
        delete tgset.last;
        await saveWorkspace(w.owner_id, data);
        await say(chat, `↩️ Desfiz no Comercial: <b>${esc(last.title)}</b>`);
        return new Response("ok");
      }
      if (last.kind === "client") {
        clientUndo(data, last);
        delete tgset.last;
        await saveWorkspace(w.owner_id, data);
        await say(chat, `↩️ Desfiz o ${esc(last.title)}.`);
        return new Response("ok");
      }
      const key = last.kind === "event" ? "events" : "tasks";
      data[key] = (data[key] || []).filter((x: any) => x.id !== last.id);
      delete tgset.last;
      await saveWorkspace(w.owner_id, data);
      await say(chat, `↩️ Apaguei: <b>${esc(last.title)}</b>`);
      return new Response("ok");
    }
    const clients: Client[] = (data.clients || []).map((c: any) => ({ id: c.id, name: c.name, companyId: c.companyId }));

    // Cadastro de cliente: "novo cliente: X\nempresa: Komunica\nwhatsapp: ..." (vem antes do Comercial, que também fala "cliente novo")
    if (isClientMessage(text)) {
      const info = parseClientMessage(text);
      if (!info) { await say(chat, `Me diga ao menos o nome. Ex.:\n<i>novo cliente: Clínica Sorriso\nempresa: Komunica\nwhatsapp: 81 99999-0000</i>`); return new Response("ok"); }
      const comp = companyId(data, info.companyHint);
      const r = upsertClient(data, info, comp, () => crypto.randomUUID());
      tgset.last = r.undo;
      await saveWorkspace(w.owner_id, data);
      const c = (data.clients || []).find((x: any) => x.id === r.id) || {};
      const compName = (data.companies || []).find((x: any) => x.id === comp)?.name || "";
      const linhas = [
        `🏢 ${esc(compName)} · ${r.kind === "Temporário" ? "Temporário (sai 5 dias depois da entrega)" : "Recorrente (fica na lista)"}`,
        c.contact ? `📞 ${esc(c.contact)}` : "",
        c.services ? `🧾 ${esc(c.services)}` : "",
        c.notes && r.created ? `📝 ${esc(String(c.notes).replace(/\n/g, " · "))}` : "",
      ].filter(Boolean).join("\n");
      const head = r.created ? `👤 <b>Cliente cadastrado: ${esc(r.name)}</b>` : `👤 <b>${esc(r.name)} já existia, atualizei${r.changed.length ? ": " + esc(r.changed.join(", ")) : " (nada mudou)"}</b>`;
      const falta = r.created && !info.companyHint ? `\n<i>Não vi a empresa, coloquei na ${esc(compName)}. Para trocar: /desfazer e mande de novo com "empresa: Komunica".</i>` : "";
      await say(chat, `${head}\n${linhas}${falta}\n\n<i>Errado? /desfazer</i>`);
      return new Response("ok");
    }

    // 0) Aviso comercial ("enviei o orçamento da Raquel", "entrou cliente novo X", "X em prospecção") -> Kanban Comercial.
    //    Orçamento colado inteiro (com "Total") segue para o passo 1.
    if (!/\btotal\b/i.test(text) && !/https?:\/\//i.test(text)) {
      const cr = commercialUpdate(data, text, () => crypto.randomUUID());
      if (cr) {
        tgset.last = cr.undo;
        await saveWorkspace(w.owner_id, data);
        await say(chat, commercialReply(cr));
        return new Response("ok");
      }
    }

    // 1) Orçamento já montado (no app do Claude) + quando lembrar de enviar.
    //    Ex.: "me lembra de enviar pra Raquel amanhã às 10h" + o orçamento colado (com "Total").
    const lines = text.split("\n");
    const headerIdx = lines.findIndex((l) => /^\s*\*?\s*or[cç]amento s/i.test(l));
    const looksQuote = /or[cç]amento/i.test(text) && /total/i.test(text) && lines.length > 2;
    if (looksQuote) {
      const instr = (headerIdx > 0 ? lines.slice(0, headerIdx) : [lines[0]]).join(" ").replace(/or[cç]amento pronto\s*:?/i, " ").trim();
      const body = (headerIdx >= 0 ? lines.slice(headerIdx) : lines.slice(1)).join("\n").trim();
      const clean = body.split("\n").map((l) => l.replace(/[*_]/g, "").trim()).filter(Boolean);
      const clienteLinha = (clean.find((l) => /^cliente\s*:/i.test(l)) || "").replace(/^cliente\s*:\s*/i, "");
      const total = (body.match(/total[^\d]*R?\$?\s*([\d.,]+)/i) || [])[1] || "";
      const when = parseMessage(instr || "hoje", clients);
      const byName = clients.find((c) => c.id === when.clientId) || (clienteLinha ? clients.find((c) => c.id === parseMessage(clienteLinha, clients).clientId) : undefined);
      const quem = byName?.name || clienteLinha || "cliente";
      const label = `${quem}${total ? ` · R$ ${total}` : ""}`.slice(0, 90);
      const title = `Enviar orçamento: ${label}`;
      const comp = companyId(data, when.companyHint, byName);
      const id = crypto.randomUUID();
      const date = when.date || isoOf(todayRecife());
      if (when.time) {
        (data.events ||= []).push({ id, title, date, time: when.time, type: "Entrega", companyId: comp, notes: `ORÇAMENTO PARA ENVIAR:\n${body}` });
      } else {
        (data.tasks ||= []).push({
          id, title, clientId: byName?.id || "", companyId: comp, type: "Outro", status: "A fazer", priority: "Alta", due: date,
          tags: ["orçamento-pronto"], attachments: [], checklist: [], notes: `ORÇAMENTO PARA ENVIAR:\n${body}`, created: new Date().toISOString(),
        });
      }
      tgset.last = { kind: when.time ? "event" : "task", id, title };
      await saveWorkspace(w.owner_id, data);
      await say(chat, `📌 <b>Vou te lembrar de enviar</b>\n${esc(label)}\n📅 ${fmtDate(date)}${when.time ? ` às ${when.time}` : ""}\n\nO texto do orçamento fica salvo na ${when.time ? "agenda" : "tarefa"}.${when.time ? "" : "\n<i>Quer hora certa? Diga \"amanhã às 10h\" junto.</i>"}\n\n<i>Errado? /desfazer</i>`);
      return new Response("ok");
    }

    // 2) Referência de conteúdo: link (Instagram, TikTok, YouTube...) + frase opcional.
    const urls = text.match(/https?:\/\/[^\s<>"]+/gi) || [];
    if (urls.length) {
      const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
      const plat = (u: string) => {
        const h = host(u);
        if (/instagram\./.test(h)) return "Instagram";
        if (/tiktok\./.test(h)) return "TikTok";
        if (/youtu\.?be/.test(h)) return "YouTube";
        if (/(^|\.)x\.com$|twitter\./.test(h)) return "X";
        if (/pinterest\./.test(h)) return "Pinterest";
        if (/behance\./.test(h)) return "Behance";
        return h || "link";
      };
      let rest = text;
      urls.forEach((u) => { rest = rest.split(u).join(" "); });
      const when = parseMessage(rest.trim() || "x", clients);
      let note = when.title === "X" ? "" : when.title;
      note = note
        .replace(/\b(coloca|coloque|bota|salva|salve|guarda|guarde|adiciona|anota)\b( isso| esse| este| essa| esta)?( (link|v[ií]deo|post|reels?|conte[uú]do))?( (nos|no|na|nas|aos|ao)( meus)? (lembretes?|planner|ozzy|tarefas?|atividades?))?/gi, " ")
        .replace(/\b(pra|para) (eu )?(usar|fazer|gravar) (como |de )?(conte[uú]do|refer[eê]ncia)( (pra|para) (a )?s[oō]zza( studio)?)?/gi, " ")
        .replace(/\b(como|de) refer[eê]ncia\b|\brefer[eê]ncia\b|\bpra s[oō]zza( studio)?\b|\bpara a s[oō]zza( studio)?\b/gi, " ")
        .replace(/\s+/g, " ").replace(/^[,.:;\-\s]+|[,.:;\-\s]+$/g, "").trim();
      const platforms = [...new Set(urls.map(plat))].join(" + ");
      const title = note.length >= 6 ? `Referência: ${note.charAt(0).toUpperCase() + note.slice(1)}` : `Referência de conteúdo (${platforms})`;
      const comp = companyId(data, when.companyHint || "sozza");
      const id = crypto.randomUUID();
      (data.tasks ||= []).push({
        id, title: title.slice(0, 140), clientId: "", companyId: comp, type: "Outro", status: "A fazer", priority: when.priority, due: when.date,
        tags: ["referência"], attachments: urls.slice(0, 5).map((u, i) => ({ name: `${plat(u)}${urls.length > 1 ? " " + (i + 1) : ""}`, url: u })),
        checklist: [], notes: `Referência salva pelo Telegram.${rest.trim() ? `\nMensagem: ${rest.trim()}` : ""}`, created: new Date().toISOString(),
      });
      tgset.last = { kind: "task", id, title };
      await saveWorkspace(w.owner_id, data);
      await say(chat, `💡 <b>Referência guardada</b>\n${esc(title)}\n🔗 ${esc(platforms)}${when.date ? `\n📅 lembrar ${fmtDate(when.date)}` : "\n📬 Vai aparecer no seu e-mail das 7h até você usar."}\n\n<i>Errado? /desfazer</i>`);
      return new Response("ok");
    }

    if (text.startsWith("/")) { await say(chat, "Não conheço esse comando. /ajuda"); return new Response("ok"); }

    const p = parseMessage(text, clients);
    let client = (data.clients || []).find((c: any) => c.id === p.clientId);
    const comp = companyId(data, p.companyHint, client);
    // Empresa escrita diferente da empresa do cliente: usa o cliente de mesmo nome nessa empresa, se houver; senão fica sem cliente.
    let clientNote = "";
    if (client && client.companyId !== comp) {
      const same = (data.clients || []).find((c: any) => c.companyId === comp && !c.archived && c.name.trim().toLowerCase() === client.name.trim().toLowerCase());
      if (!same) clientNote = `\n<i>${esc(client.name)} está cadastrada em outra empresa, então deixei a tarefa sem cliente.</i>`;
      client = same;
    }
    p.clientId = client?.id || "";
    p.clientName = client?.name || "";
    const id = crypto.randomUUID();
    if (p.kind === "event") {
      (data.events ||= []).push({ id, title: p.title, date: p.date, time: p.time, type: EVENT_TYPES.includes(p.type) ? p.type : "Outro", companyId: comp, notes: "Criado pelo Telegram." });
    } else {
      (data.tasks ||= []).push({
        id, title: p.title, clientId: p.clientId, companyId: comp, type: TASK_TYPES.includes(p.type) ? p.type : "Outro",
        status: "A fazer", priority: p.priority, due: p.date, tags: [], attachments: [], checklist: [],
        notes: "Criada pelo Telegram.", created: new Date().toISOString(),
      });
    }
    tgset.last = { kind: p.kind, id, title: p.title };
    await saveWorkspace(w.owner_id, data);

    const compName = (data.companies || []).find((c: any) => c.id === comp)?.name || "";
    const bits = [p.kind === "event" ? `📅 ${fmtDate(p.date)} às ${p.time}` : `📅 ${fmtDate(p.date)}`, p.type !== "Outro" ? p.type : "", p.clientName, `🏢 ${compName}`].filter(Boolean);
    await say(chat, `✅ <b>${p.kind === "event" ? "Compromisso" : "Tarefa"} anotad${p.kind === "event" ? "o" : "a"}</b>\n${esc(p.title)}\n${esc(bits.join(" · "))}${p.priority === "Alta" ? "\n🔴 Prioridade alta (avisa na véspera)" : p.priority === "Baixa" ? "\n⚪ Prioridade baixa" : ""}${clientNote}${p.date ? "" : "\n<i>Sem data. Para dar prazo, mande de novo com \"amanhã\", \"sexta\", \"dia 10\"…</i>"}\n\n<i>Errado? /desfazer</i>`);
  } catch (e) {
    console.error(e);
    await say(chat, "⚠️ Não consegui salvar no Ozzy agora. Tenta de novo em 1 minuto.");
  }
  return new Response("ok");
});
