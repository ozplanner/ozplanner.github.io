// Ozzy — cadastro de cliente pelo Telegram (sem IA).
// "novo cliente: Clínica Sorriso\nempresa: Komunica\nwhatsapp: 81 99999-0000\nserviços: 8 reels por mês\ntipo: recorrente"
// "cadastrar cliente Padaria Central, sozza, temporário, 81 98888-7777"
// Se já existe cliente com o mesmo nome na mesma empresa, atualiza os dados em vez de duplicar.

export type ClientInfo = {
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

export function isClientMessage(text: string): boolean { return START.test(text); }

export function parseClientMessage(text: string): ClientInfo | null {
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

export type ClientResult = { id: string; name: string; companyId: string; kind: string; created: boolean; changed: string[];
  undo: { kind: "client"; title: string; id: string; created: boolean; snap?: any } };

export function upsertClient(data: any, info: ClientInfo, companyId: string, newId: () => string, now = new Date()): ClientResult {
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

export function clientUndo(data: any, u: ClientResult["undo"]) {
  if (u.created) { data.clients = (data.clients || []).filter((c: any) => c.id !== u.id); return; }
  const c = (data.clients || []).find((x: any) => x.id === u.id);
  if (c && u.snap) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, u.snap); }
}
