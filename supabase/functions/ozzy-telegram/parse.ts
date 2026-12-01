// Ozzy — leitor de mensagens em português (sem IA).
// "amanhã finalizar roteiro da Avvistare urgente" -> tarefa com prazo, cliente e prioridade.
// "sexta 15h gravação na WR" -> compromisso com hora.

export type Client = { id: string; name: string; companyId?: string };
export type Parsed = {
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
export function todayRecife(now = new Date()): Date {
  const r = new Date(now.getTime() - 3 * 3600_000);
  return new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth(), r.getUTCDate()));
}
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400_000);

export function parseMessage(raw: string, clients: Client[], now = new Date()): Parsed {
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

export function fmtDate(isoDate: string): string {
  if (!isoDate) return "sem prazo";
  const [y, mo, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  const wd = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][dt.getUTCDay()];
  return `${wd} ${pad(d)}/${pad(mo)}`;
}
