// Ozzy — avisos comerciais pelo Telegram (sem IA).
// "enviei o orçamento da Raquel Rolim e do Joab"  -> Kanban Comercial, etapa "Proposta enviada"
// "entrou cliente novo: Clínica Sorriso"          -> etapa "Fechado"
// "a Padaria Central está em prospecção"          -> etapa "Novo contato"
// "negociando com a WR" / "a Avvistare desistiu"  -> "Negociação" / "Cancelado"
// Se a oportunidade já existe (mesmo nome), só muda a etapa. Lembretes de "mandar orçamento" daquele nome são concluídos.

export type Stage = "Novo contato" | "Proposta enviada" | "Negociação" | "Fechado" | "Cancelado";
export type CommercialResult = {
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
export function dealOf(text: string): { names: string[]; service: string } {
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
export function commercialStage(text: string): Stage | null {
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

export function commercialUpdate(data: any, text: string, newId: () => string, now = new Date()): CommercialResult | null {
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
export function commercialUndo(data: any, u: CommercialResult["undo"]) {
  data.opportunities = (data.opportunities || []).filter((o: any) => !u.created.includes(o.id));
  for (const m of u.moved) { const o = (data.opportunities || []).find((x: any) => x.id === m.id); if (o) { if (m.snap) { for (const k of Object.keys(o)) delete o[k]; Object.assign(o, m.snap); } else o.status = m.prev; } }
  for (const id of u.done) { const t = (data.tasks || []).find((x: any) => x.id === id); if (t) t.status = "A fazer"; }
  data.clients = (data.clients || []).filter((c: any) => !(u.clientsCreated || []).includes(c.id));
  for (const cs of u.clientSnaps || []) { const c = (data.clients || []).find((x: any) => x.id === cs.id); if (c) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, cs.snap); } }
}
