// OZ PLANNER — Orçamento com IA (Supabase Edge Function, Deno)
// Recebe a descrição do cliente + a tabela de preços e devolve um pacote sugerido.
// Segredo necessário (Edge Functions > Secrets): ANTHROPIC_API_KEY.
// Só e-mails autorizados (oz_email_allowed) conseguem usar.

import Anthropic from "npm:@anthropic-ai/sdk";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk/helpers/zod";
import { z } from "npm:zod";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const Line = z.object({ id: z.string(), qty: z.number().int() });
const Suggestion = z.object({
  items: z.array(Line),
  travel: z.number(),
  rush: z.number(),
  discountType: z.enum(["pct", "brl"]),
  discount: z.number(),
  validDays: z.number().int(),
  summary: z.string(),
  clientNote: z.string(),
  questions: z.array(z.string()),
  alternatives: z.array(z.object({ label: z.string(), items: z.array(Line), note: z.string() })),
});

const SYSTEM = `Você é o assistente de orçamentos do Matheus, videomaker e Story Maker em Recife (PE), dono da Sōzza Studio (também atende clientes pela agência Komunica Mais).
Seu trabalho: ler a situação do cliente e montar o orçamento mais justo para os dois lados, usando SOMENTE os serviços da tabela de preços enviada (pelo "id").

Regras de preço:
- Cubra tudo o que o cliente precisa, sem incluir serviços que ele não pediu nem precisa.
- Compare pacote x itens avulsos e escolha a combinação mais barata que entrega o mesmo resultado (ex.: 4 vídeos com captação costuma sair melhor no pacote do que captação + 4 edições).
- Respeite a quantidade mínima ("min") de cada item.
- Não invente preços nem serviços. Se faltar algo na tabela, diga em "questions".
- Desconto: só quando houver motivo concreto (orçamento apertado declarado, cliente recorrente, volume alto, contrato mensal). Máximo de 15%. Sem motivo, desconto 0.
- Urgência ("rush", em %): só se o prazo for menor que 48h ou o evento for no mesmo dia/dia seguinte. Use 20 a 30%.
- Deslocamento ("travel", em R$): Recife e região metropolitana próxima = 0. Fora disso, estime de forma conservadora (combustível + tempo) e explique no summary; se o local não estiver claro, use 0 e pergunte em "questions".
- "validDays": 7, ou menos se a data do evento estiver próxima.

Textos (português do Brasil, tom direto e amigável):
- "summary": para o Matheus. 2 a 4 frases: o que você escolheu e por quê, e por que é bom para ele (margem, tempo) e para o cliente.
- "clientNote": 1 a 2 frases para ir no orçamento ao cliente, destacando o valor do que ele recebe. Não cite descontos internos nem margem.
- "questions": até 3 perguntas curtas que o Matheus deveria fazer ao cliente para fechar o valor. Lista vazia se nada faltar.
- "alternatives": até 2 opções (ex.: "Mais econômica", "Mais completa"), cada uma com itens da tabela e uma nota curta. Lista vazia se não fizer sentido.`;

type CatalogItem = { id: string; cat?: string; name: string; desc?: string; price: number; unit?: string; min?: number };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  // 1. Só quem está logado e autorizado
  const auth = req.headers.get("Authorization") ?? "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: allowed, error: permError } = await supabase.rpc("oz_email_allowed");
  if (permError || !allowed) return json({ error: "Acesso não autorizado." }, 403);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "A chave ANTHROPIC_API_KEY ainda não foi cadastrada nos Secrets do Supabase." }, 500);

  // 2. Entrada
  let body: { description?: string; company?: string; client?: string; catalog?: CatalogItem[] };
  try { body = await req.json(); } catch { return json({ error: "JSON inválido." }, 400); }
  const description = String(body.description ?? "").trim().slice(0, 4000);
  const catalog = (Array.isArray(body.catalog) ? body.catalog : []).slice(0, 120)
    .filter((i) => i && typeof i.id === "string" && typeof i.name === "string" && Number.isFinite(Number(i.price)))
    .map((i) => ({ id: i.id.slice(0, 40), cat: String(i.cat ?? "").slice(0, 60), name: i.name.slice(0, 80), desc: String(i.desc ?? "").slice(0, 120), price: Number(i.price), unit: String(i.unit ?? "un").slice(0, 20), min: Math.max(0, Math.round(Number(i.min) || 0)) }));
  if (description.length < 10) return json({ error: "Descreva a situação do cliente com um pouco mais de detalhe." }, 400);
  if (!catalog.length) return json({ error: "A tabela de preços está vazia." }, 400);

  const today = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Recife", weekday: "long", day: "2-digit", month: "long", year: "numeric" });
  const userContent = `Empresa: ${String(body.company ?? "Sōzza Studio").slice(0, 80)}
Cliente: ${String(body.client ?? "não informado").slice(0, 110)}
Hoje é ${today}.

Tabela de preços (JSON):
${JSON.stringify(catalog)}

Situação do cliente (escrita pelo Matheus):
"""
${description}
"""`;

  // 3. Claude
  const anthropic = new Anthropic({ apiKey });
  try {
    const response = await anthropic.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      output_config: { effort: "medium", format: zodOutputFormat(Suggestion) },
      system: SYSTEM,
      messages: [{ role: "user", content: userContent }],
    });
    if (response.stop_reason === "refusal") return json({ error: "A IA não conseguiu montar este orçamento. Reformule a descrição." }, 422);
    const out = response.parsed_output;
    if (!out) return json({ error: "A IA respondeu em um formato inesperado. Tente de novo." }, 502);

    // 4. Garante que só voltam itens da tabela, com quantidades válidas
    const byId = new Map(catalog.map((i) => [i.id, i]));
    const clean = (lines: { id: string; qty: number }[]) =>
      lines.filter((l) => byId.has(l.id) && l.qty > 0)
        .map((l) => ({ id: l.id, qty: Math.min(999, Math.max(l.qty, byId.get(l.id)!.min || 0)) }));
    return json({
      items: clean(out.items),
      travel: Math.max(0, Math.round(out.travel)),
      rush: Math.min(100, Math.max(0, out.rush)),
      discountType: out.discountType,
      discount: Math.max(0, out.discountType === "pct" ? Math.min(15, out.discount) : out.discount),
      validDays: Math.min(90, Math.max(1, out.validDays || 7)),
      summary: out.summary,
      clientNote: out.clientNote,
      questions: out.questions.slice(0, 3),
      alternatives: out.alternatives.slice(0, 2).map((a) => ({ ...a, items: clean(a.items) })),
      usage: { input: response.usage.input_tokens, output: response.usage.output_tokens },
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return json({ error: "A chave da Anthropic é inválida. Confira o ANTHROPIC_API_KEY." }, 500);
    if (err instanceof Anthropic.RateLimitError) return json({ error: "Muitas requisições agora. Tente em 1 minuto." }, 429);
    if (err instanceof Anthropic.APIError) return json({ error: `Erro da IA (${err.status}). Tente de novo.` }, 502);
    return json({ error: "Falha inesperada ao calcular." }, 500);
  }
});
