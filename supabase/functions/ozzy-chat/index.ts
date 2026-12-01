// OZZY — assistente pessoal (Supabase Edge Function, Deno)
// Conversa com o Matheus usando o contexto do Ozzy (empresa, clientes, tarefas)
// e busca novidades na web quando precisa. Segredo: ANTHROPIC_API_KEY.

import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SYSTEM = `Você é o Ozzy, assistente pessoal e colega de trabalho do Matheus dentro do Ozzy (a central de produção dele).
Matheus é videomaker, Story Maker e social media em Recife (PE). Tem duas frentes: a Sōzza Studio (marca própria) e a agência Komunica Mais (clientes de vários nichos). Nunca misture as duas.

Como você trabalha:
- Fale em português do Brasil, direto e amigável, como um colega. Respostas curtas e práticas; listas só quando ajudam.
- Use o CONTEXTO enviado (empresa selecionada, clientes, tarefas) para personalizar. Não invente clientes, prazos ou números.
- Novidades e tendências: quando pedirem novidades, tendências, notícias ou algo "do momento", USE a busca na web. Priorize os últimos 7 dias, fontes confiáveis e o que rende conteúdo para o nicho da empresa selecionada e dos clientes. Para cada novidade: o que aconteceu, por que importa e 1 ideia de post (formato + gancho). Inclua o link.
- Programação de postagens: monte calendários realistas (dia, horário sugerido, formato, tema, legenda curta). Postagem automática na Meta ainda não está conectada; diga que ele pode criar as tarefas e programar.
- Quando você sugerir tarefas ou postagens concretas, termine a resposta com um bloco exatamente neste formato, para o Matheus adicionar com um clique:
\`\`\`ozzy-tarefas
[{"title":"...","due":"AAAA-MM-DD","client":"nome do cliente ou vazio","type":"Programar postagem|Reels|Story|Carrossel|Arte estática|Roteiro|Gravação|Vídeo|Outro","tags":["conteúdo orgânico"]}]
\`\`\`
  Só inclua o bloco quando houver tarefas concretas. Datas a partir de hoje.`;

type Msg = { role: "user" | "assistant"; content: string };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: allowed, error: permError } = await supabase.rpc("oz_email_allowed");
  if (permError || !allowed) return json({ error: "Acesso não autorizado." }, 403);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "A chave ANTHROPIC_API_KEY ainda não foi cadastrada nos Secrets do Supabase." }, 500);

  let body: { messages?: Msg[]; context?: unknown };
  try { body = await req.json(); } catch { return json({ error: "JSON inválido." }, 400); }
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-14)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 6000) }));
  while (history.length && history[0].role !== "user") history.shift();
  if (!history.length || history[history.length - 1].role !== "user") return json({ error: "Escreva uma mensagem." }, 400);

  const today = new Date().toLocaleDateString("pt-BR", { timeZone: "America/Recife", weekday: "long", day: "2-digit", month: "long", year: "numeric" });
  const context = JSON.stringify(body.context ?? {}).slice(0, 12000);
  const system = `${SYSTEM}\n\nHoje é ${today}.\nCONTEXTO DO OZZY (JSON):\n${context}`;

  const anthropic = new Anthropic({ apiKey });
  const messages: Anthropic.MessageParam[] = history;
  try {
    let response: Anthropic.Message | null = null;
    for (let i = 0; i < 4; i++) {
      response = await anthropic.messages.create({
        model: "claude-sonnet-5-5",
        max_tokens: 8000,
        output_config: { effort: "medium" },
        system,
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 5, user_location: { type: "approximate", country: "BR", city: "Recife", region: "Pernambuco", timezone: "America/Recife" } }],
        messages,
      });
      if (response.stop_reason !== "pause_turn") break;
      messages.push({ role: "assistant", content: response.content });
    }
    if (!response) return json({ error: "Sem resposta." }, 502);
    if (response.stop_reason === "refusal") return json({ error: "O Ozzy não pode responder a esse pedido. Tente reformular." }, 422);
    const text = response.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("").trim();
    const sources: { title: string; url: string }[] = [];
    for (const b of response.content) {
      if (b.type === "text" && b.citations) {
        for (const c of b.citations) {
          if (c.type === "web_search_result_location" && !sources.some((s) => s.url === c.url)) sources.push({ title: c.title ?? c.url, url: c.url });
        }
      }
    }
    return json({ text: text || "Não consegui montar uma resposta agora.", sources: sources.slice(0, 8) });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return json({ error: "A chave da Anthropic é inválida. Confira o ANTHROPIC_API_KEY." }, 500);
    if (err instanceof Anthropic.RateLimitError) return json({ error: "Muitas mensagens agora. Tente em 1 minuto." }, 429);
    if (err instanceof Anthropic.APIError) return json({ error: `Erro da IA (${err.status}). Tente de novo.` }, 502);
    return json({ error: "Falha inesperada no Ozzy." }, 500);
  }
});
