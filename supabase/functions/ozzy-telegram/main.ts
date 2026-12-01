// OZZY — bot do Telegram (Supabase Edge Function, Deno). Sem IA, sem custo.
// Mensagem livre -> tarefa/compromisso no Ozzy. Comandos: /hoje, /semana, /desfazer, /ajuda.
// Segredo: TELEGRAM_BOT_TOKEN. Ligar: abrir .../functions/v1/ozzy-telegram?setup=1 uma vez.
// Segurança: o Telegram manda um cabeçalho secreto (derivado do token) e só o 1º chat que falar com o bot fica ligado.
// "Verify JWT" desta função fica DESLIGADO (o Telegram não manda login do Supabase).

import { createClient } from "npm:@supabase/supabase-js@2";
import { parseMessage, fmtDate, todayRecife, type Client } from "./parse.ts";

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

function companyId(data: any, hint: string, client?: any) {
  if (client?.companyId) return client.companyId;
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

const HELP = `Me manda a tarefa do jeito que você falaria:
• <i>amanhã finalizar roteiro da Avvistare</i>
• <i>sexta 15h gravação na WR</i> (com hora vira compromisso)
• <i>dia 10 cobrar orçamento da Raquel urgente</i>
• <i>postar carrossel da Sōzza hoje</i>

Datas: hoje, amanhã, sexta, dia 10, 10/12, 5 de janeiro, semana que vem.
"urgente" ou "importante" = prioridade alta (avisa na véspera).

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
      const last = tgset.last as { kind: string; id: string; title: string } | undefined;
      if (!last) { await say(chat, "Não tem nada para desfazer."); return new Response("ok"); }
      const key = last.kind === "event" ? "events" : "tasks";
      data[key] = (data[key] || []).filter((x: any) => x.id !== last.id);
      delete tgset.last;
      await saveWorkspace(w.owner_id, data);
      await say(chat, `↩️ Apaguei: <b>${esc(last.title)}</b>`);
      return new Response("ok");
    }
    if (text.startsWith("/")) { await say(chat, "Não conheço esse comando. /ajuda"); return new Response("ok"); }

    const clients: Client[] = (data.clients || []).map((c: any) => ({ id: c.id, name: c.name, companyId: c.companyId }));
    const p = parseMessage(text, clients);
    const client = (data.clients || []).find((c: any) => c.id === p.clientId);
    const comp = companyId(data, p.companyHint, client);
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
    const bits = [p.kind === "event" ? `📅 ${fmtDate(p.date)} às ${p.time}` : `📅 ${fmtDate(p.date)}`, p.type !== "Outro" ? p.type : "", p.clientName || compName].filter(Boolean);
    await say(chat, `✅ <b>${p.kind === "event" ? "Compromisso" : "Tarefa"} anotado${p.kind === "event" ? "" : "a"}</b>\n${esc(p.title)}\n${esc(bits.join(" · "))}${p.priority === "Alta" ? "\n🔴 Prioridade alta (avisa na véspera)" : ""}${p.date ? "" : "\n<i>Sem data. Para dar prazo, mande de novo com \"amanhã\", \"sexta\", \"dia 10\"…</i>"}\n\n<i>Errado? /desfazer</i>`);
  } catch (e) {
    console.error(e);
    await say(chat, "⚠️ Não consegui salvar no Ozzy agora. Tenta de novo em 1 minuto.");
  }
  return new Response("ok");
});
