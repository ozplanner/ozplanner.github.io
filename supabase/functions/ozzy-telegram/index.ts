// OZZY — bot do Telegram (Supabase Edge Function, Deno). Sem IA, sem custo.
// Mensagem livre -> tarefa/compromisso no Ozzy. Comandos: /hoje, /semana, /desfazer, /ajuda.
// Segredo: TELEGRAM_BOT_TOKEN. Ligar: abrir .../functions/v1/ozzy-telegram?setup=1 uma vez.
// Segurança: o Telegram manda um cabeçalho secreto (derivado do token) e só o 1º chat que falar com o bot fica ligado.
// "Verify JWT" desta função fica DESLIGADO (o Telegram não manda login do Supabase).

import { createClient } from "npm:@supabase/supabase-js@2";

/* ======== leitor de mensagens (parse.ts) ======== */
// Ozzy — leitor de mensagens em português (sem IA).
// "amanhã finalizar roteiro da Avvistare urgente" -> tarefa com prazo, cliente e prioridade.
// "sexta 15h gravação na WR" -> compromisso com hora.

type Client = { id: string; name: string; companyId?: string };
type Parsed = {
  kind: "task" | "event";
  title: string;
  date: string; // AAAA-MM-DD ou ""
  time: string; // HH:MM ou ""
  priority: "Alta" | "Normal" | "Baixa";
  type: string;
  clientId: string;
  clientName: string;
  companyHint: "" | "sozza" | "komunica";
};

const WEEKDAYS: [RegExp, number][] = [
  [/\bdomingo\b/, 0], [/\bsegunda(-feira)?\b/, 1], [/\bter[cç]a(-feira)?\b/, 2], [/\bquarta(-feira)?\b/, 3],
  [/\bquinta(-feira)?\b/, 4], [/\bsexta(-feira)?\b/, 5], [/\bs[aá]bado\b/, 6],
];
const MONTHS = ["janeiro", "fevereiro", "mar[cç]o", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const TYPES: [RegExp, string][] = [
  [/\b(postar|postagem|publicar|agendar post|programar)\b/, "Programar postagem"],
  [/\broteiros?\b/, "Roteiro"],
  [/\b(grava[cç][aã]o|gravar|captar|capta[cç][aã]o)\b/, "Gravação"],
  [/\breels?\b/, "Reels"],
  [/\b(stories|story)\b/, "Story"],
  [/\bcarross[eé]is?|carrossel\b/, "Carrossel"],
  [/\bmotion\b/, "Motion"],
  [/\b(arte|card|post est[aá]tico)\b/, "Arte estática"],
  [/\b(editar|edi[cç][aã]o|v[ií]deo)\b/, "Vídeo"],
  [/\b(reuni[aã]o|call|meet)\b/, "Reunião"],
];

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** "hoje" em Recife como data UTC à meia-noite */
function todayRecife(now = new Date()): Date {
  const r = new Date(now.getTime() - 3 * 3600_000);
  return new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth(), r.getUTCDate()));
}
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000);

function parseMessage(raw: string, clients: Client[], now = new Date()): Parsed {
  // Aspas soltas do ditado do teclado ("R” aquel") saem do título
  let text = " " + raw.trim().replace(/[“”"]/g, "").replace(/\s+/g, " ") + " ";
  let low = text.toLowerCase();
  const today = todayRecife(now);
  let date = "", time = "";
  const cut = (re: RegExp) => { text = text.replace(re, " "); low = text.toLowerCase(); };

  // ---- hora: "às 15h", "15h30", "15:30", "as 9h"
  let m = low.match(/\s(?:[aà]s?\s+)?([01]?\d|2[0-3])(?:h|:)([0-5]\d)?(?:min)?\b/);
  if (m) { time = `${pad(+m[1])}:${m[2] ?? "00"}`; cut(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")); }

  // ---- data
  if ((m = low.match(/\bdepois de amanh[aã](?!\p{L})/u))) { date = iso(addDays(today, 2)); cut(/\bdepois de amanh[aã](?!\p{L})/iu); }
  else if ((m = low.match(/\bamanh[aã](?!\p{L})/u))) { date = iso(addDays(today, 1)); cut(/\bamanh[aã](?!\p{L})/iu); }
  else if ((m = low.match(/\bhoje\b/))) { date = iso(today); cut(/\bhoje\b/i); }
  else if ((m = low.match(/\bem (\d{1,2}) dias?\b/))) { date = iso(addDays(today, +m[1])); cut(/\bem \d{1,2} dias?\b/i); }
  else if ((m = low.match(/\b(?:dia\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    let y = m[3] ? +m[3] : today.getUTCFullYear(); if (y < 100) y += 2000;
    let d = new Date(Date.UTC(y, +m[2] - 1, +m[1]));
    if (!m[3] && d < today) d = new Date(Date.UTC(y + 1, +m[2] - 1, +m[1]));
    date = iso(d); cut(/\b(?:dia\s+)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/i);
  } else if ((m = low.match(new RegExp(`\\b(?:dia\\s+)?(\\d{1,2}) de (${MONTHS.join("|")})\\b`)))) {
    const mi = MONTHS.findIndex((x) => new RegExp(`^${x}$`).test(m![2]));
    let d = new Date(Date.UTC(today.getUTCFullYear(), mi, +m[1]));
    if (d < today) d = new Date(Date.UTC(today.getUTCFullYear() + 1, mi, +m[1]));
    date = iso(d); cut(new RegExp(`\\b(?:dia\\s+)?\\d{1,2} de (${MONTHS.join("|")})\\b`, "i"));
  } else if ((m = low.match(/\bdia (\d{1,2})\b/))) {
    const n = +m[1];
    let d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), n));
    if (d < today) d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, n));
    date = iso(d); cut(/\bdia \d{1,2}\b/i);
  } else if (/\b(da|de|pra|para a|para)\s+(semana que vem|pr[oó]xima semana)\b/.test(low)) {
    // "roteiros da semana que vem": a semana é o assunto; prazo = sexta desta semana
    const toFri = (5 - today.getUTCDay() + 7) % 7;
    date = iso(addDays(today, today.getUTCDay() === 6 ? 6 : toFri));
  } else if (/\b(semana que vem|pr[oó]xima semana)\b/.test(low)) {
    const toMon = ((8 - today.getUTCDay()) % 7) || 7;
    date = iso(addDays(today, toMon)); cut(/\b(semana que vem|pr[oó]xima semana)\b/i);
  } else {
    for (const [re, wd] of WEEKDAYS) {
      if (re.test(low)) {
        let diff = (wd - today.getUTCDay() + 7) % 7;
        if (diff === 0) diff = 7;
        if (/\b(que vem|pr[oó]xim[ao])\b/.test(low) && diff < 7) { /* próxima sexta = a sexta que vem */ }
        date = iso(addDays(today, diff));
        cut(new RegExp(`\\b(na |no |nesta |neste |essa |esse |pr[oó]xim[ao] )?${re.source.replace(/\\b/g, "")}( que vem)?\\b`, "i"));
        break;
      }
    }
  }
  if (time && !date) date = iso(today);

  // ---- prioridade
  let priority: Parsed["priority"] = "Normal";
  if (/\b(prioridade\s*:?\s*)?(m[eé]dia|normal)\s*[.!]?\s*$|\bprioridade\s*:?\s*(m[eé]dia|normal)\b/.test(low)) {
    cut(/\b(prioridade\s*:?\s*)?(m[eé]dia|normal)\b\s*[.!]?\s*$|\bprioridade\s*:?\s*(m[eé]dia|normal)\b/gi);
  } else if (/\b(prioridade\s*:?\s*)?baixa\s*[.!]?\s*$|\bprioridade\s*:?\s*baixa\b|\bbaixa prioridade\b/.test(low)) {
    priority = "Baixa"; cut(/\b(prioridade\s*:?\s*)?baixa\b\s*[.!]?\s*$|\bprioridade\s*:?\s*baixa\b|\bbaixa prioridade\b/gi);
  } else if (/\b(urgente|importante|prioridade)\b|!{1,}\s*$/.test(low)) {
    priority = "Alta"; cut(/\b(urgente|importante|prioridade(\s*:?\s*alta)?)\b/gi); text = text.replace(/!+\s*$/, " ");
  }

  // ---- empresa: "Empresa: Komunica", "(komunica)", "na Sōzza"... A empresa escrita na mensagem MANDA
  //      (vale mais que a empresa do cliente). O trecho sai do título.
  let companyHint: Parsed["companyHint"] = "";
  if (/\bkomunica( mais)?\b/.test(low)) companyHint = "komunica";
  else if (/\bs[oō]zza( studio)?\b/i.test(low)) companyHint = "sozza";
  if (companyHint) cut(/\(?\s*\b(?:(?:na|da|pela|pra|para a|para)\s+)?(?:empresa\s*:?\s*)?(?:komunica(?:\s+mais)?|s[oō]zza(?:\s+studio)?)\b\s*\)?\s*[,;:-]?/gi);

  // ---- cliente (nome cadastrado aparecendo no texto)
  let clientId = "", clientName = "";
  const nlow = norm(text);
  const sorted = [...clients].sort((a, b) => b.name.length - a.name.length);
  for (const c of sorted) {
    const full = norm(c.name).trim();
    const first = full.split(/\s+/)[0];
    if (full.length >= 3 && nlow.includes(full)) { clientId = c.id; clientName = c.name; break; }
    if (first.length >= 4 && new RegExp(`\\b${first}\\b`).test(nlow)) { clientId = c.id; clientName = c.name; break; }
    const sig = c.name.trim().split(/\s+/)[0];
    if (sig.length >= 2 && sig.length < 4 && sig === sig.toUpperCase() && new RegExp(`(^|\\s)${sig}(\\s|$|[.,!?])`).test(text)) { clientId = c.id; clientName = c.name; break; }
  }

  // ---- tipo
  let type = "Outro";
  for (const [re, t] of TYPES) if (re.test(norm(low)) || re.test(low)) { type = t; break; }

  // ---- título limpo
  let title = text
    .replace(/\b(me lembra(r)? de|lembrar de|lembrete:?|lembrete de|tarefa:?|atividade:?|empresa:?|anota(r)?:?|coloca(r)?( uma)? (tarefa|atividade)( de| pra| para)?|preciso|tenho que|tenho de)\b/gi, " ")
    .replace(/\s+/g, " ").trim()
    .replace(/^(de|da|do|pra|para|que|e|,|-|:)\s+/i, "")
    .replace(/\s+(de|da|do|pra|para|na|no|e|,|-)$/i, "");
  if (!title) title = raw.trim();
  title = title.charAt(0).toUpperCase() + title.slice(1);

  const kind = time ? "event" : "task";
  if (kind === "event" && type === "Outro") type = "Outro";
  return { kind, title: title.slice(0, 140), date, time, priority, type, clientId, clientName, companyHint };
}

function fmtDate(isoDate: string): string {
  if (!isoDate) return "sem prazo";
  const [y, mo, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const wd = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][dt.getUTCDay()];
  return `${wd} ${pad(d)}/${pad(mo)}`;
}

/* ======== avisos comerciais (commercial.ts) ======== */
// Ozzy — avisos comerciais pelo Telegram (sem IA).
// "enviei o orçamento da Raquel Rolim e do Joab"  -> Kanban Comercial, etapa "Proposta enviada"
// "entrou cliente novo: Clínica Sorriso"          -> etapa "Fechado"
// "a Padaria Central está em prospecção"          -> etapa "Novo contato"
// "negociando com a WR" / "a Avvistare desistiu"  -> "Negociação" / "Cancelado"
// Se a oportunidade já existe (mesmo nome), só muda a etapa. Lembretes de "mandar orçamento" daquele nome são concluídos.

type Stage = "Novo contato" | "Proposta enviada" | "Negociação" | "Fechado" | "Cancelado";
type CommercialResult = {
  stage: Stage;
  items: { id: string; name: string; created: boolean; prev?: string }[];
  doneTasks: { id: string; title: string }[];
  undo: { kind: "commercial"; title: string; created: string[]; moved: { id: string; prev: string; snap?: any }[]; done: string[]; clientsCreated?: string[]; clientSnaps?: { id: string; snap: any }[] };
  clients: { name: string; kind: string; created: boolean }[];
  service: string;
};

const nrm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[“”"'‘’]/g, "").trim();

// Ordem importa: o primeiro que bater decide a etapa.
const RULES: { stage: Stage; re: RegExp }[] = [
  { stage: "Cancelado", re: /\b(nao fechou|nao vai fechar|desistiu|desistiram|cancelou|cancelaram|recusou|recusaram|perdi (o|a)?\s*cliente)\b/ },
  { stage: "Fechado", re: /\b(entrou(?! em contato)|entraram|fechou|fecharam|fechei|fechamos|aprovou|aprovaram|cliente novo|nova cliente|novo cliente|novos clientes|virou cliente|contratou|contrataram|assinou|assinaram)\b/ },
  { stage: "Negociação", re: /\b(negociando|negociacao|em negociacao|contraproposta|pediu desconto|pediram desconto)\b/ },
  { stage: "Proposta enviada", re: /\b((enviei|mandei|enviamos|mandamos|passei|repassei)\b.{0,40}\b(orcamentos?|propostas?)|(orcamentos?|propostas?)\b.{0,60}\b(enviad[oa]s?|mandad[oa]s?))\b/ },
  { stage: "Novo contato", re: /\b(prospeccao|prospectando|prospectei|prospectado|novo contato|novo lead|chegou (um|uma) lead|lead novo|entrou em contato|me chamou|chamou no (whats|whatsapp|direct|insta))\b/ },
];

// Pedido de tarefa (futuro) não é aviso comercial: "mandar orçamento pra X amanhã", "prospectar 10 clínicas".
const FUTURE = /\b(me lembra|lembrar|lembrete|tenho que|preciso|vou |mandar|enviar|fazer|montar|prospectar|amanha|depois de amanha|semana que vem)\b/;

// O \b do JavaScript não entende acento ("está" não termina em \b). U() troca por uma borda que entende.
const UB = String.raw`(?:(?<=^|[^\p{L}\p{N}])(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])(?=[^\p{L}\p{N}]|$))`;
const U = (re: RegExp) => new RegExp(re.source.split(String.raw`\b`).join(UB), re.flags.includes("u") ? re.flags : re.flags + "u");

// Palavras que tiramos para sobrar só o(s) nome(s).
const FILLER = [
  /\b(entrou em contato|me chamou|chamou)( (pelo|no|na|via) (whats|whatsapp|zap|direct|insta|instagram|telefone|e-?mail|site))?\b/gi, /\b(pelo|no|na|via) (whats|whatsapp|zap|direct|insta|instagram|site)\b/gi,
  /\bna empresa (s[oō]zza|sozza|komunica)( studio| mais)?\b/gi, /\b(pela|pra|para a|da) (s[oō]zza|sozza|komunica)( studio| mais)?\b/gi,
  /\b(s[oō]zza|sozza) studio\b/gi, /\bkomunica mais\b/gi,
  /\b(s[oó] )?(pra|para) (avisar|informar|registrar)( que)?\b/gi, /\b(informando|avisando|registrando|lembrando)( que)?\b/gi,
  /\b(coloca|coloque|bota|anota|joga|move|mova|passa)( isso| ai| a[ií])?( (no|na|pro|para o|pra) (comercial|kanban|funil|crm)( do ozzy)?)?\b/gi,
  /\b(no|na|pro|para o|pra) (comercial|kanban|funil|crm)( do ozzy)?\b/gi,
  /\b(j[aá] )?(enviei|mandei|enviamos|mandamos|passei|repassei)\b/gi, /\b(enviad[oa]s?|mandad[oa]s?)\b/gi,
  /\b(os|o|as|a|um|uma|dois|duas|tr[eê]s)?\s*(or[cç]amentos?|propostas?)\b/gi,
  /\b(entrou|entraram|fechou|fecharam|fechei|fechamos|aprovou|aprovaram|virou|contratou|contrataram|assinou|assinaram)( com| o| a| um| uma)?\b/gi,
  /\b(um |uma |o |a |os |as )?(clientes? novos?|novas? clientes?|novos? clientes?|clientes?)\b/gi,
  /\b(est[aá]|est[aã]o|t[aá]|ficou|ficaram|segue|seguem)?\s*(em )?(prospec[cç][aã]o|negocia[cç][aã]o)\b/gi,
  /\b(prospectando|prospectei|prospectado|negociando|novo contato|novo lead|lead novo|entrou em contato|me chamou)\b/gi,
  /\b(n[aã]o fechou|n[aã]o vai fechar|desistiu|desistiram|cancelou|cancelaram|recusou|recusaram|pediu desconto|pediram desconto|contraproposta)\b/gi,
  /\b(hoje|ontem|agora|agora h[aá] pouco|ainda|tamb[eé]m|j[aá]|que|com sucesso)\b/gi,
  /R?\$\s*[\d.,]+(\s*(mil|reais))?/gi,
];
const LEAD = /^(e|de|da|do|das|dos|para|pra|pro|ao|à|a|o|com|na|no|pela|pelo|que|um|uma|:|,|-|\.)\s+/i;
const TAIL = /\s+(e|de|da|do|para|pra|pro|com|na|no|que|a|o)$/i;

// Minúsculo e sem acento, com o MESMO tamanho do texto original (para achar posições).
const flat = (s: string) => [...s].map((c) => (c.length === 1 ? c.normalize("NFD")[0] : c).toLowerCase()).join("");

// O verbo do aviso. Quem vem ANTES é o cliente ("Raquel fechou ..."); depois vêm cliente ou serviços.
const TRIGGER = /\b(entrou em contato|me chamou|nao fechou|nao vai fechar|fechei com|fechamos com|fechou com|fecharam com|negociando com|esta em prospeccao|estao em prospeccao|em prospeccao|esta em negociacao|em negociacao|virou cliente|fechou|fecharam|fechei|fechamos|entrou|entraram|aprovou|aprovaram|contratou|contrataram|assinou|assinaram|enviei|mandei|enviamos|mandamos|passei|repassei|desistiu|desistiram|cancelou|cancelaram|recusou|recusaram|negociando|prospectando|prospectei)\b/;
// Onde começam os serviços/valores: "o contrato", "no valor de", "R$", "2h", "4 vídeos"...
const SERVICE = /(\b(o |um |a )?(contrato|pacote|plano)\b|\bno valor\b|\bvalor\b|r\$|\b\d+\s*(h|horas?|videos?|fotos?|reels|artes?|posts?|carrosse(l|is)|stories|cards?|edicoes|diarias?)\b|\bservicos?\b)/;

function serviceOf(s: string): string {
  if (!s.trim()) return "";
  const custom = /personalizad/i.test(s);
  let t = s.replace(/[“”"‘’]/g, " ")
    .replace(U(/\b(pelo|no|na|via) (whats|whatsapp|zap|direct|insta|instagram|telefone|site)\b/gi), " ")
    .replace(U(/\b(por|de|a|no valor( total)?( de)?)?\s*R\$\s*[\d.,]+(\s*(mil|reais))?/gi), " ")
    .replace(U(/\bno valor( total)?( de)?\b/gi), " ").replace(/R?\$\s*[\d.,]+(\s*(mil|reais))?/gi, " ")
    .replace(U(/\b(o |um |a )?(contrato|pacote|plano)( personalizad[oa])?\b/gi), " ").replace(U(/\bpersonalizad[oa]\b/gi), " ")
    .replace(U(/\bcapita[cç][aã]o\b/gi), "captação");
  const items = t.split(U(/\s*(?:,|;|\+|\be\b)\s*/i)).map((p) => {
    let x = p.replace(/\s+/g, " ").trim().replace(/[.!?:…]+$/g, "").trim();
    for (let i = 0; i < 4; i++) x = x.replace(LEAD, "").replace(TAIL, "").trim();
    return x;
  }).filter((x) => x.length >= 2 && /\p{L}/u.test(x));
  if (!items.length) return custom ? "Personalizado" : "";
  const list = items.join(" + ");
  return ((custom ? "Personalizado: " : "") + list.charAt(0).toUpperCase() + list.slice(1)).slice(0, 160);
}

/** Separa cliente(s) e serviços: "Raquel fechou o contrato de 2h de captação, 4 vídeos e fotos" -> [Raquel] + serviços. */
function dealOf(text: string): { names: string[]; service: string } {
  const f = flat(text);
  const m = TRIGGER.exec(f);
  if (!m) return { names: names(text), service: "" };
  const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
  const fromBefore = names(before);
  if (fromBefore.length) return { names: fromBefore, service: serviceOf(after) };
  const sm = SERVICE.exec(flat(after));
  const namePart = sm ? after.slice(0, sm.index) : after;
  return { names: names(namePart), service: sm ? serviceOf(after.slice(sm.index)) : "" };
}

function names(text: string): string[] {
  let t = " " + text.replace(/[“”"‘’]/g, " ").replace(/\s+/g, " ") + " ";
  for (const re of FILLER) t = t.replace(U(re), " ");
  return t
    .split(U(/\s*(?:,|;|\/|&|\+|\be tamb[eé]m\b|\be\b)\s*/i))
    .map((p) => {
      let s = p.replace(/\s+/g, " ").trim().replace(/[.!?:]+$/g, "").trim();
      for (let i = 0; i < 4; i++) s = s.replace(LEAD, "").replace(TAIL, "").trim();
      return s;
    })
    .filter((s) => s.length >= 2 && /\p{L}/u.test(s))
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .slice(0, 8);
}

function companyOf(data: any, text: string): string {
  const low = nrm(text);
  const comps = data.companies || [];
  const want = /\bkomunica\b/.test(low) ? "komunica" : "sozza";
  const c = comps.find((c: any) => c.id === want || nrm(c.name).replace("ō", "o").includes(want.slice(0, 4)));
  return (c || comps[0] || { id: "sozza" }).id;
}

/** Reconhece o aviso comercial. Devolve a etapa ou null (aí segue como tarefa comum). */
function commercialStage(text: string): Stage | null {
  const low = " " + nrm(text) + " ";
  const rule = RULES.find((r) => r.re.test(low));
  if (!rule) return null;
  // "mandar orçamento pra X amanhã" é tarefa; "mandei orçamento" é aviso.
  if (rule.stage === "Proposta enviada" || rule.stage === "Novo contato") {
    const pastOrState = /\b(enviei|mandei|enviamos|mandamos|passei|repassei|enviad[oa]s?|mandad[oa]s?|prospeccao|prospectando|prospectei|prospectado|novo contato|novo lead|lead novo|entrou em contato|me chamou|chamou no)\b/.test(low);
    if (!pastOrState && FUTURE.test(low)) return null;
  }
  return rule.stage;
}

function commercialUpdate(data: any, text: string, newId: () => string, now = new Date()): CommercialResult | null {
  const stage = commercialStage(text);
  if (!stage) return null;
  const deal = dealOf(text);
  const list = deal.names;
  if (!list.length) return null;
  const nowIso = now.toISOString();
  const today = new Date(now.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
  const comp = companyOf(data, text);
  const value = list.length === 1 ? (text.match(/R?\$\s*([\d.]+(?:,\d{1,2})?)/) || [])[1] : undefined;
  const ops: any[] = (data.opportunities ||= []);
  const res: CommercialResult = { stage, service: deal.service, items: [], doneTasks: [], clients: [], undo: { kind: "commercial", title: "", created: [], moved: [], done: [], clientsCreated: [], clientSnaps: [] } };

  for (const name of list) {
    const key = nrm(name);
    const found = ops.find((o) => { const k = nrm(o.name || ""); return k === key || (key.length >= 4 && (k.includes(key) || key.includes(k)) && k.length >= 4); });
    let op: any = found;
    if (found) {
      const prev = found.status || "Novo contato";
      res.undo.moved.push({ id: found.id, prev, snap: structuredClone(found) });
      found.status = stage;
      found.updatedAt = nowIso;
      if (value) found.value = Math.max(0, Number(value.replace(/\./g, "").replace(",", ".")) || 0);
      if (deal.service) found.service = deal.service;
      found.notes = `${found.notes ? found.notes + "\n" : ""}${today.split("-").reverse().join("/")}: ${stage} (Telegram)`;
      res.items.push({ id: found.id, name: found.name, created: false, prev });
    } else {
      const id = newId();
      op = {
        id, name: name.slice(0, 110), companyId: comp, contact: "", service: deal.service,
        value: value ? Math.max(0, Number(value.replace(/\./g, "").replace(",", ".")) || 0) : 0,
        nextContact: stage === "Proposta enviada" ? new Date(Date.parse(today) + 3 * 86400_000).toISOString().slice(0, 10) : "",
        status: stage, notes: `Criada pelo Telegram: "${text.slice(0, 300)}"`, created: nowIso, updatedAt: nowIso,
      };
      ops.push(op);
      res.undo.created.push(id);
      res.items.push({ id, name, created: true });
    }
    // Fechou = vira cliente (Recorrente fica; Temporário sai 5 dias depois da entrega — regra do app)
    if (stage === "Fechado") ensureClient(data, op, text, nowIso, res, newId);
    // Lembretes de "mandar/enviar orçamento" deste nome ficam concluídos
    if (stage !== "Novo contato") {
      const first = key.split(/\s+/).find((w) => w.length >= 3 && !["esposa", "marido", "doutora", "doutor", "dra", "dr"].includes(w)) || key;
      for (const t of data.tasks || []) {
        if (t.status === "Concluído") continue;
        const tl = nrm(t.title || "");
        const isQuoteTask = /\b(mandar|enviar|envia|manda|cobrar)\b.*\b(orcamento|proposta)\b|\b(orcamento|proposta)\b.*\b(mandar|enviar)\b|^enviar orcamento:/.test(tl) || (t.tags || []).includes("orçamento-pronto");
        if (isQuoteTask && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(tl) && !res.undo.done.includes(t.id)) {
          t.status = "Concluído";
          t.updatedAt = nowIso;
          t.notes = `${t.notes ? t.notes + "\n" : ""}Concluída pelo Telegram (${stage}).`;
          res.undo.done.push(t.id);
          res.doneTasks.push({ id: t.id, title: t.title });
        }
      }
    }
  }
  res.undo.title = `${res.items.map((i) => i.name).join(", ")} → ${stage}`;
  return res;
}

function ensureClient(data: any, op: any, text: string, nowIso: string, res: CommercialResult, newId: () => string) {
  const clients: any[] = (data.clients ||= []);
  const name = String(op.name || "").trim();
  let c = (op.convertedClientId && clients.find((x) => x.id === op.convertedClientId))
    || clients.find((x) => x.companyId === op.companyId && String(x.name || "").trim().toLowerCase() === name.toLowerCase());
  if (c) {
    if (c.archived) {
      res.undo.clientSnaps!.push({ id: c.id, snap: structuredClone(c) });
      Object.assign(c, { archived: false, archivedAt: null, deliveredAt: "", deliveredAuto: false, reactivatedAt: nowIso });
    }
    res.clients.push({ name: c.name, kind: c.kind === "Temporário" ? "Temporário" : "Recorrente", created: false });
  } else {
    const kind = /\b(mensal|mensalidade|recorrente|todo mes|por mes|assinatura|fixo)\b/.test(nrm(`${text} ${op.service || ""}`)) ? "Recorrente" : "Temporário";
    c = { id: newId(), name, companyId: op.companyId, contact: op.contact || "", services: op.service || "", contract: kind === "Recorrente" ? "Mensal" : "Avulso",
      kind, notes: op.notes || "", created: nowIso, attachments: [], fromOpportunity: op.id };
    clients.push(c);
    res.undo.clientsCreated!.push(c.id);
    res.clients.push({ name, kind, created: true });
  }
  op.convertedClientId = c.id;
}

/** Desfaz o último aviso comercial. */
function commercialUndo(data: any, u: CommercialResult["undo"]) {
  data.opportunities = (data.opportunities || []).filter((o: any) => !u.created.includes(o.id));
  for (const m of u.moved) { const o = (data.opportunities || []).find((x: any) => x.id === m.id); if (o) { if (m.snap) { for (const k of Object.keys(o)) delete o[k]; Object.assign(o, m.snap); } else o.status = m.prev; } }
  for (const id of u.done) { const t = (data.tasks || []).find((x: any) => x.id === id); if (t) t.status = "A fazer"; }
  data.clients = (data.clients || []).filter((c: any) => !(u.clientsCreated || []).includes(c.id));
  for (const cs of u.clientSnaps || []) { const c = (data.clients || []).find((x: any) => x.id === cs.id); if (c) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, cs.snap); } }
}

/* ======== cadastro de cliente (clientes.ts) — isolado para os nomes internos não colidirem ======== */
type ClientInfo = any; type ClientResult = any;
const { isClientMessage, parseClientMessage, upsertClient, clientUndo } = (() => {
// Ozzy — cadastro de cliente pelo Telegram (sem IA).
// "novo cliente: Clínica Sorriso\nempresa: Komunica\nwhatsapp: 81 99999-0000\nserviços: 8 reels por mês\ntipo: recorrente"
// "cadastrar cliente Padaria Central, sozza, temporário, 81 98888-7777"
// Se já existe cliente com o mesmo nome na mesma empresa, atualiza os dados em vez de duplicar.

type ClientInfo = {
  name: string; companyHint: "" | "sozza" | "komunica"; contact: string; services: string;
  kind: "" | "Recorrente" | "Temporário"; contract: string; notes: string[];
};

// "novo cliente", "cadastrar cliente", "adicionar cliente", "add cliente", "cliente:" no começo da mensagem
const START = /^\s*(?:(?:cadastr\w*|adicion\w*|add|inclu\w*|cria\w*|registr\w*)\s+(?:(?:o|a|um|uma|novo|nova)\s+)*clientes?|nov[oa]s?\s+clientes?|clientes?\s+nov[oa]s?|clientes?\s*:)\s*[:\-–]?\s*/i;
const LABELS: [RegExp, keyof typeof KEYS][] = [
  [/nome( do cliente)?/, "name"], [/empresa|marca/, "company"], [/whats(app)?|zap|telefone|fone|celular|contato|n[uú]mero/, "contact"],
  [/e-?mail/, "email"], [/insta(gram)?|@/, "instagram"], [/servi[cç]os?( contratados?)?|pacote|plano/, "services"],
  [/tipo( de cliente)?/, "kind"], [/contrato/, "contract"], [/valor|pre[cç]o/, "value"], [/obs(erva[cç](ao|oes|ão|ões))?|notas?|detalhes?/, "notes"],
];
const KEYS = { name: 1, company: 1, contact: 1, email: 1, instagram: 1, services: 1, kind: 1, contract: 1, value: 1, notes: 1 };
// Minúsculo e sem acento, com o MESMO tamanho do texto (as posições achadas valem no texto original)
const flat = (s: string) => [...s].map((c) => (c.length === 1 ? c.normalize("NFD")[0] : c).toLowerCase()).join("");
const PHONE = /(?:\+?55\s*)?\(?\d{2}\)?\s*9?\s?\d{4}[-.\s]?\d{4}/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const INSTA = /(?:^|\s)@[\w.]{2,30}\b/;

function companyOf(s: string): ClientInfo["companyHint"] {
  const f = flat(s);
  if (/\bkomunica\b/.test(f)) return "komunica";
  if (/\bs[oō]?zza\b|\bsozza\b/.test(f)) return "sozza";
  return "";
}
function kindOf(s: string): ClientInfo["kind"] {
  const f = flat(s);
  if (/\b(recorrente|mensal|mensalidade|fixo|assinatura|todo mes)\b/.test(f)) return "Recorrente";
  if (/\b(temporari[oa]|avulso|pontual|unico|so (um|uma)|evento)\b/.test(f)) return "Temporário";
  return "";
}

function isClientMessage(text: string): boolean { return START.test(text); }

function parseClientMessage(text: string): ClientInfo | null {
  const m = START.exec(text);
  if (!m) return null;
  const body = text.slice(m[0].length).trim();
  if (!body) return null;
  const info: ClientInfo = { name: "", companyHint: "", contact: "", services: "", kind: "", contract: "", notes: [] };

  // Campos com rótulo ("empresa: X"), em linhas separadas ou na mesma linha separados por ; ou ,
  const labelRe = new RegExp(`(^|[\\n;,]|\\s)\\s*(${LABELS.map(([r]) => r.source).join("|")})\\s*:`, "gi");
  const fb = flat(body);
  const hits: { key: keyof typeof KEYS; start: number; end: number }[] = [];
  let h: RegExpExecArray | null;
  while ((h = labelRe.exec(fb))) {
    const label = h[2];
    const key = LABELS.find(([r]) => new RegExp(`^(${r.source})$`).test(label))?.[1];
    if (key) hits.push({ key, start: h.index + h[1].length, end: labelRe.lastIndex });
  }
  const clean = (s: string) => s.replace(/^[\s,;:\-–]+|[\s,;:\-–.]+$/g, "").replace(/\s+/g, " ").trim();
  let free = body;
  if (hits.length) {
    free = body.slice(0, hits[0].start);
    hits.forEach((x, i) => {
      const val = clean(body.slice(x.end, i + 1 < hits.length ? hits[i + 1].start : body.length));
      if (!val) return;
      if (x.key === "name") info.name = val;
      else if (x.key === "company") info.companyHint = companyOf(val);
      else if (x.key === "contact") info.contact = val;
      else if (x.key === "email") info.notes.push(`E-mail: ${val}`);
      else if (x.key === "instagram") info.notes.push(`Instagram: ${val.startsWith("@") ? val : "@" + val.replace(/^.*instagram\.com\//i, "").replace(/\/.*$/, "")}`);
      else if (x.key === "services") info.services = val;
      else if (x.key === "kind") info.kind = kindOf(val) || (/(recorr|mensal)/i.test(flat(val)) ? "Recorrente" : "Temporário");
      else if (x.key === "contract") info.contract = val;
      else if (x.key === "value") info.notes.push(`Valor: ${val}`);
      else if (x.key === "notes") info.notes.push(val);
    });
  }

  // Texto livre (sem rótulo): "Padaria Central, sozza, temporário, 81 98888-7777, 4 reels"
  const pieces = free.split(/\s*(?:\n|,|;|\s-\s|\s–\s)\s*/).map(clean).filter(Boolean);
  const rest: string[] = [];
  for (const p0 of pieces) {
    let p = p0;
    const ph = p.match(PHONE); if (ph && !info.contact) { info.contact = ph[0].trim(); p = clean(p.replace(ph[0], " ")); }
    const em = p.match(EMAIL); if (em) { info.notes.push(`E-mail: ${em[0]}`); p = clean(p.replace(em[0], " ")); }
    const ig = p.match(INSTA); if (ig) { info.notes.push(`Instagram: ${ig[0].trim()}`); p = clean(p.replace(ig[0], " ")); }
    const comp = companyOf(p); const kind = kindOf(p);
    if (comp && !info.companyHint) info.companyHint = comp;
    if (kind && !info.kind) info.kind = kind;
    // tira as palavras de empresa/tipo que sobraram no pedaço
    p = clean(p.replace(/\(?\b(?:(?:na|da|pela|pra|para a|para)\s+)?(?:empresa\s*:?\s*)?(?:komunica(?:\s+mais)?|s[oō]zza(?:\s+studio)?)\b\)?/gi, " ")
      .replace(/\b(cliente\s+)?(recorrente|mensal|tempor[aá]ri[oa]|avulso|pontual)\b/gi, " "));
    if (p) rest.push(p);
  }
  if (!info.name && rest.length) info.name = rest.shift()!;
  if (rest.length && !info.services) info.services = rest.join(" + ");
  else if (rest.length) info.notes.push(rest.join(" · "));

  // Nome: tira "da/do" e quebras; primeira letra maiúscula
  info.name = clean(info.name.replace(/^(o|a|os|as|da|do|de)\s+/i, "")).slice(0, 110);
  if (!info.name || info.name.length < 2) return null;
  info.name = info.name.charAt(0).toUpperCase() + info.name.slice(1);
  if (!info.companyHint) info.companyHint = companyOf(text);
  if (!info.kind) info.kind = kindOf(text);
  info.services = info.services.slice(0, 160);
  info.contact = info.contact.slice(0, 160);
  return info;
}

type ClientResult = { id: string; name: string; companyId: string; kind: string; created: boolean; changed: string[];
  undo: { kind: "client"; title: string; id: string; created: boolean; snap?: any } };

function upsertClient(data: any, info: ClientInfo, companyId: string, newId: () => string, now = new Date()): ClientResult {
  const clients: any[] = (data.clients ||= []);
  const nowIso = now.toISOString();
  const key = info.name.trim().toLowerCase();
  const found = clients.find((c) => c.companyId === companyId && String(c.name || "").trim().toLowerCase() === key);
  if (found) {
    const snap = structuredClone(found);
    const changed: string[] = [];
    if (found.archived) { Object.assign(found, { archived: false, archivedAt: null, deliveredAt: "", deliveredAuto: false, reactivatedAt: nowIso }); changed.push("reativado"); }
    if (info.contact && info.contact !== found.contact) { found.contact = info.contact; changed.push("contato"); }
    if (info.services && info.services !== found.services) { found.services = info.services; changed.push("serviços"); }
    if (info.kind && info.kind !== (found.kind || "Recorrente")) { found.kind = info.kind; changed.push("tipo"); }
    if (info.contract && info.contract !== found.contract) { found.contract = info.contract; changed.push("contrato"); }
    if (info.notes.length) { found.notes = `${found.notes ? found.notes + "\n" : ""}${info.notes.join("\n")}`; changed.push("observações"); }
    return { id: found.id, name: found.name, companyId, kind: found.kind || "Recorrente", created: false, changed,
      undo: { kind: "client", title: `atualização de ${found.name}`, id: found.id, created: false, snap } };
  }
  const kind = info.kind || "Recorrente";
  const c = { id: newId(), name: info.name, companyId, contact: info.contact, services: info.services,
    contract: info.contract || (kind === "Recorrente" ? "Mensal" : "Avulso"), kind, notes: info.notes.join("\n"),
    created: nowIso, attachments: [], fromTelegram: true };
  clients.push(c);
  return { id: c.id, name: c.name, companyId, kind, created: true, changed: [], undo: { kind: "client", title: `cadastro de ${c.name}`, id: c.id, created: true } };
}

function clientUndo(data: any, u: ClientResult["undo"]) {
  if (u.created) { data.clients = (data.clients || []).filter((c: any) => c.id !== u.id); return; }
  const c = (data.clients || []).find((x: any) => x.id === u.id);
  if (c && u.snap) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, u.snap); }
}

return { isClientMessage, parseClientMessage, upsertClient, clientUndo };
})();

/* ======== bot ======== */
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
