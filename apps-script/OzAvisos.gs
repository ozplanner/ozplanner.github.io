/**
 * OZZY — Avisos no Gmail e na agenda do Google
 * --------------------------------------------------------------
 * Roda na sua conta Google (script.google.com).
 *  - Todo dia às 7h: e-mail com prioridades (postagens a programar, prazos),
 *    aprovações paradas, lembretes, leads e assuntos em alta por nicho.
 *  - Todo dia às 12h e às 19h: SÓ se houver tarefa de prioridade alta vencendo hoje
 *    (ou atrasada) e ainda não concluída, um aviso curto de atenção.
 *  - A cada 30 min: vigia as pastas do Drive dos clientes (Prontos/Finalizados/Roteiros)
 *    e move as tarefas para "Aguardando aprovação" pelo bot do Ozzy.
 *  - A cada 3 horas: copia tarefas com prazo e compromissos para a agenda
 *    "Ozzy" do Google Agenda, com lembrete no celular e por e-mail
 *    (postagens e prioridade alta avisam no dia anterior).
 *
 * Emojis: o GmailApp quebra os "grandes" (🟠, 💡) e eles chegavam como "������".
 * Por isso o assunto usa só emojis simples e o HTML passa por emojiParaHtml().
 *
 * Configuração (uma vez):
 *  - Configurações do projeto (engrenagem) > Propriedades do script > adicionar
 *    OZ_TOKEN = conteúdo do arquivo token-avisos.txt (fica só no seu PC).
 *  - Rodar a função instalar() e autorizar Gmail e Agenda.
 *  - Para testar na hora: rodar enviarAgora() e sincronizarAgenda().
 */

const OZ = {
  supabaseUrl: 'https://ahthbmpgqwruqlpjctrd.supabase.co',
  // Chave pública (anon). Ela sozinha não lê nada: os dados só saem com o OZ_TOKEN.
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFodGhibXBncXdydXFscGpjdHJkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ0OTYzNDMsImV4cCI6MjExMDA3MjM0M30.0DJBKfjnEMUjwdw-7-FsGatIYfl-y-F2FSpCL3cHpFY',
  appUrl: 'https://ozzyapp.github.io/',
  hora: 7,
  horaAlerta: 12, // aviso de atenção: prioridade alta ainda aberta no dia
  horaNoite: 19,  // mesmo aviso à noite (hora em que o Matheus produz em casa)
  fuso: 'America/Recife'
};

// Em alta: só o nicho do Matheus (não o dos clientes). Google Notícias, filtrado por fontes confiáveis.
// Manchetes de sites internacionais são traduzidas para o português. Nada vem do X/Twitter.
const FONTES_BR = ['g1.globo.com', 'globo.com', 'tecnoblog.net', 'canaltech.com.br', 'tecmundo.com.br', 'olhardigital.com.br', 'techtudo.com.br',
  'meioemensagem.com.br', 'b9.com.br', 'propmark.com.br', 'adnews.com.br', 'mobiletime.com.br', 'telaviva.com.br', 'exame.com',
  'estadao.com.br', 'folha.uol.com.br', 'uol.com.br', 'cnnbrasil.com.br', 'bbc.com'];
const FONTES_EN = ['theverge.com', 'techcrunch.com', 'socialmediatoday.com', 'engadget.com', 'adweek.com', 'reuters.com',
  'petapixel.com', 'nofilmschool.com', 'wired.com', '9to5mac.com', 'businessinsider.com', 'cnbc.com'];
const MEUS_NICHOS = [
  { nome: 'Edição de vídeo', dias: 7,
    pt: 'intitle:CapCut OR intitle:"Premiere Pro" OR intitle:"DaVinci Resolve" OR intitle:"After Effects" OR intitle:"edição de vídeo" OR intitle:Adobe',
    en: 'intitle:CapCut OR intitle:"Premiere Pro" OR intitle:"DaVinci Resolve" OR intitle:"After Effects" OR intitle:"video editing"' },
  { nome: 'Redes sociais', dias: 2,
    pt: 'intitle:Instagram OR intitle:TikTok OR intitle:Reels OR intitle:"YouTube Shorts" OR intitle:Threads',
    en: 'intitle:Instagram OR intitle:TikTok OR intitle:Reels OR intitle:"YouTube Shorts"' },
  { nome: 'Criadores de conteúdo', dias: 4,
    pt: 'intitle:"criadores de conteúdo" OR intitle:"creator economy" OR intitle:influenciadores OR intitle:"social media"',
    en: 'intitle:"creator economy" OR intitle:"content creators" OR intitle:creators' },
  { nome: 'Design', dias: 5,
    pt: 'intitle:Canva OR intitle:Figma OR intitle:Photoshop OR intitle:"design gráfico" OR intitle:"motion design"',
    en: 'intitle:Canva OR intitle:Figma OR intitle:Photoshop OR intitle:"Adobe Firefly"' }
];

function instalar() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['enviarResumoDiario', 'sincronizarAgenda', 'enviarAlertaMeioDia', 'enviarAlertaNoite', 'vigiarDrive'].includes(t.getHandlerFunction()))
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('enviarResumoDiario').timeBased().everyDays(1).atHour(OZ.hora).inTimezone(OZ.fuso).create();
  ScriptApp.newTrigger('enviarAlertaMeioDia').timeBased().everyDays(1).atHour(OZ.horaAlerta).inTimezone(OZ.fuso).create();
  ScriptApp.newTrigger('enviarAlertaNoite').timeBased().everyDays(1).atHour(OZ.horaNoite).inTimezone(OZ.fuso).create();
  ScriptApp.newTrigger('sincronizarAgenda').timeBased().everyHours(3).create();
  ScriptApp.newTrigger('vigiarDrive').timeBased().everyMinutes(30).create();
  sincronizarAgenda();
  vigiarDrive(); // 1ª passada: só anota o que já existe nas pastas
  Logger.log('Pronto: resumo ~' + OZ.hora + 'h, avisos de urgentes ~' + OZ.horaAlerta + 'h e ~' + OZ.horaNoite + 'h (só se houver) e agenda "Ozzy" a cada 3 horas.');
}

/* ---------- Aviso do meio-dia: só prioridade alta que vence hoje (ou atrasada) e ainda não foi concluída ---------- */
function urgentesAbertas(data, today) {
  return (data.tasks || []).filter(t => t.status !== 'Concluído' && t.priority === 'Alta' && t.due && t.due <= today)
    .sort((a, b) => a.due.localeCompare(b.due));
}
// Textos de cada horário (tom de conversa, como um colega lembrando)
const ALERTA = {
  dia: {
    selo: 'OZZY · LEMBRETE DO MEIO-DIA',
    assunto: (t, mais) => `\u{23F0} Matheus, ainda dá tempo: ${t}${mais}`,
    oi: 'Oi, Matheus! Passando rapidinho.',
    intro: n => n > 1 ? 'Essas tarefas importantes ainda não foram entregues hoje:' : 'Essa tarefa importante ainda não foi entregue hoje:',
    fim: 'A tarde ainda é sua. Quando terminar, é só arrastar para <b>Entregue ✓</b> no Ozzy que eu paro de avisar.',
    botao: 'Abrir minhas tarefas'
  },
  noite: {
    selo: 'OZZY · LEMBRETE DA NOITE',
    assunto: (t, mais) => `\u{2B50} Boa noite, Matheus! Ficou pendente: ${t}${mais}`,
    oi: 'Boa noite, Matheus!',
    intro: n => `Agora que você está em casa, que tal fechar ${n > 1 ? 'essas' : 'essa'} aqui antes de encerrar o dia?`,
    fim: 'Se não der hoje, tudo bem: muda o prazo no Ozzy e eu te lembro no dia certo. Bom trabalho!',
    botao: 'Abrir minhas tarefas'
  }
};
function alertaHtml(data, list, today, momento) {
  const tx = ALERTA[momento || 'dia'];
  const rows = list.map(t => {
    const late = t.due < today;
    const client = clientName(data, t.clientId) || 'Interna';
    return `<p style="margin:0 0 12px;font-size:15px;font-weight:700;color:${late ? '#e76b70' : '#ff8845'}">${esc(t.title)}<br><span style="font-size:12px;font-weight:500;color:#8d8d92">${esc(client)} · ${late ? 'está atrasada desde ' + fmt(t.due) : 'vence hoje'}${t.status && t.status !== 'A fazer' ? ' · parou em ' + esc(t.status) : ''}</span></p>`;
  }).join('');
  return `<div style="background:#0a0a0a;padding:28px 12px;font-family:Inter,Arial,sans-serif;color:#f5f5f5"><div style="max-width:620px;margin:0 auto">
    <p style="margin:0 0 14px;color:#ff5a00;font-size:11px;letter-spacing:.14em;font-weight:800">${tx.selo}</p>
    <h1 style="margin:0 0 8px;font-size:20px;letter-spacing:-.02em">${tx.oi}</h1>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#cfcfd2">${tx.intro(list.length)}</p>
    <div style="background:#1a1512;border:1px solid #ff5a0044;border-radius:16px;padding:18px 22px 8px">${rows}</div>
    <p style="margin:16px 0 0;font-size:14px;line-height:1.55;color:#cfcfd2">${tx.fim}</p>
    <p style="text-align:center;margin:22px 0 0"><a href="${OZ.appUrl}#tasks" style="background:#ff5a00;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;font-size:14px">${tx.botao}</a></p>
    <p style="color:#6c6c72;font-size:11px;text-align:center;margin-top:20px">Só te aviso quando tem tarefa de prioridade alta para hoje (ou atrasada) ainda aberta. — Ozzy</p>
  </div></div>`;
}
function alertaAssunto(data, list, momento) {
  const t = list[0];
  const c = clientName(data, t.clientId);
  const mais = list.length > 1 ? ` e mais ${list.length - 1}` : '';
  return ALERTA[momento || 'dia'].assunto(`${t.title}${c ? ' (' + c + ')' : ''}`, mais);
}
function enviarAlerta(momento) {
  const payload = lerOzzy();
  const data = payload.data || {};
  const prefs = Object.assign({ email: '' }, (data.settings || {}).digest || {});
  const today = Utilities.formatDate(new Date(), OZ.fuso, 'yyyy-MM-dd');
  const list = urgentesAbertas(data, today);
  if (!list.length) return; // nada urgente aberto: não manda nada
  GmailApp.sendEmail(prefs.email || payload.email, semEmojiGrande(alertaAssunto(data, list, momento)), 'Abra este e-mail em um leitor com HTML.',
    { htmlBody: emojiParaHtml(alertaHtml(data, list, today, momento)), name: 'Ozzy' });
}
/* ---------- Vigia do Drive (a cada 30 min) ----------
   Olha a "Pasta do Drive" ligada em cada cliente (Links do cliente) e as subpastas dela.
   - Pasta com "pront" ou "finaliz" no nome (nova, ou com arquivo novo) -> tarefas abertas de vídeo ou card
     do cliente vão para "Aguardando aprovação" (o tipo sai do nome da pasta ou das pastas de cima).
   - Pasta com "roteiro" no nome que recebeu arquivo novo -> tarefas de tipo Roteiro vão para "Aguardando aprovação".
   Na 1ª vez que vê um cliente, só anota o que já existe (não mexe em nada antigo).
   Quem move as tarefas e avisa no Telegram é o bot do Ozzy (ação drive-prontos). */
const DRIVE_AREA = [['videos', /v[ií]deo|reels?|motion/i], ['cards', /card|arte|carross|post|design|stor(y|ies)/i]];
function driveRootIds(c) {
  const links = (c.attachments || []).filter(a => /drive\.google\.com\/drive\/(u\/\d+\/)?folders\//.test(String(a.url || '')));
  const own = links.filter(a => /^pasta do drive/i.test(String(a.name || '')));
  return [...new Set((own.length ? own : links).map(a => String(a.url).match(/folders\/([\w-]+)/)[1]))];
}
function driveAreaOf(path) {
  for (let i = path.length - 1; i >= 0; i--) for (const [area, re] of DRIVE_AREA) if (re.test(path[i])) return area;
  return 'todos';
}
function vigiarDrive() {
  const data = lerOzzy().data || {};
  const props = PropertiesService.getScriptProperties();
  const state = props.getProperties(); // 'dv_<pasta>' = último arquivo visto (ms) · 'dc_<cliente>' = cliente já visto
  const novo = {};
  const eventos = [];
  const inicio = Date.now();
  (data.clients || []).filter(c => !c.archived).forEach(c => {
    const roots = driveRootIds(c);
    if (!roots.length) return;
    const baseline = !state['dc_' + c.id];
    const walk = (folder, path, depth) => {
      if (depth > 4 || Date.now() - inicio > 300000) return;
      const it = folder.getFolders();
      while (it.hasNext()) {
        const f = it.next();
        const name = f.getName();
        const p = path.concat(name);
        const pronta = /pront|finaliz/i.test(name) && !/quase/i.test(name);
        const roteiro = /roteiro/i.test(name);
        if (pronta || roteiro) {
          const key = 'dv_' + f.getId();
          const last = state[key] !== undefined ? Number(state[key]) : undefined;
          let newest = 0, novos = 0, total = 0;
          const fi = f.getFiles();
          while (fi.hasNext()) { const t = fi.next().getDateCreated().getTime(); total++; if (t > newest) newest = t; if (last !== undefined && t > last) novos++; }
          const pastaNova = last === undefined;
          const dispara = !baseline && (roteiro && !pronta ? (pastaNova ? total > 0 : novos > 0) : (pastaNova || novos > 0));
          if (dispara) eventos.push({ clientId: c.id, area: roteiro && !pronta ? 'roteiros' : driveAreaOf(p.slice(1)), folderName: p.slice(1).join(' › '), folderUrl: f.getUrl(), novos: pastaNova ? (total || 'pasta nova') : novos });
          novo[key] = String(Math.max(newest, f.getDateCreated().getTime(), last || 0));
        }
        walk(f, p, depth + 1);
      }
    };
    roots.forEach(id => { try { const r = DriveApp.getFolderById(id); walk(r, [r.getName()], 0); } catch (e) { Logger.log('Sem acesso à pasta ' + id + ' (' + c.name + '): ' + e); } });
    novo['dc_' + c.id] = '1';
  });
  props.setProperties(novo);
  const token = String(props.getProperty('OZ_TOKEN') || '').trim();
  eventos.forEach(ev => {
    if (typeof ev.novos !== 'number') delete ev.novos;
    const r = UrlFetchApp.fetch(OZ.supabaseUrl + '/functions/v1/ozzy-telegram', { method: 'post', contentType: 'application/json',
      headers: { 'x-ozzy-token': token }, payload: JSON.stringify(Object.assign({ action: 'drive-prontos' }, ev)), muteHttpExceptions: true });
    Logger.log(ev.folderName + ' -> ' + r.getResponseCode() + ' ' + r.getContentText().slice(0, 200));
  });
  Logger.log('Vigia do Drive: ' + eventos.length + ' novidade(s).');
}

function enviarAlertaMeioDia() { enviarAlerta('dia'); }
function enviarAlertaNoite() { enviarAlerta('noite'); }

function lerOzzy() {
  const token = PropertiesService.getScriptProperties().getProperty('OZ_TOKEN');
  if (!token) throw new Error('Falta a propriedade OZ_TOKEN (Configurações do projeto > Propriedades do script).');
  const res = UrlFetchApp.fetch(OZ.supabaseUrl + '/rest/v1/rpc/oz_digest', {
    method: 'post', contentType: 'application/json',
    headers: { apikey: OZ.anonKey, Authorization: 'Bearer ' + OZ.anonKey },
    payload: JSON.stringify({ p_token: token.trim() }), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Supabase respondeu ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  const payload = JSON.parse(res.getContentText());
  if (!payload) throw new Error('Token não reconhecido pelo Ozzy. Confira o OZ_TOKEN.');
  return payload;
}

/* ---------- Agenda do Google ("Ozzy") ---------- */
function sincronizarAgenda() {
  const data = lerOzzy().data || {};
  const cal = CalendarApp.getCalendarsByName('Ozzy')[0] || CalendarApp.createCalendar('Ozzy', { color: CalendarApp.Color.ORANGE });
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 45 * 86400000);
  // Remove só os eventos criados pelo Ozzy nessa janela e recria (sempre igual ao que está no app)
  cal.getEvents(start, end).filter(e => (e.getDescription() || '').indexOf('[ozzy]') >= 0).forEach(e => e.deleteEvent());
  const inWindow = d => { const x = new Date(d + 'T12:00:00'); return x >= start && x < end; };
  (data.tasks || []).filter(t => t.due && t.status !== 'Concluído' && inWindow(t.due)).forEach(t => {
    const important = t.type === 'Programar postagem' || t.priority === 'Alta';
    const client = clientName(data, t.clientId);
    const ev = cal.createAllDayEvent((important ? '\u{2691} ' : '') + t.title + (client ? ' · ' + client : ''), new Date(t.due + 'T00:00:00'),
      { description: `${t.type || 'Tarefa'} · ${t.status || 'A fazer'}${(t.tags || []).length ? '\nTags: ' + t.tags.join(', ') : ''}\n${OZ.appUrl}#tasks\n[ozzy]` });
    ev.removeAllReminders();
    if (important) { ev.addPopupReminder(9 * 60); ev.addEmailReminder(9 * 60); } // véspera, por volta das 15h
    ev.addPopupReminder(15); // no dia
  });
  (data.events || []).filter(e => e.date && inWindow(e.date)).forEach(e => {
    const desc = `${e.type || 'Compromisso'}${e.notes ? '\n' + e.notes : ''}\n[ozzy]`;
    let ev;
    if (e.time) {
      const s = new Date(`${e.date}T${e.time}:00`);
      ev = cal.createEvent(e.title, s, new Date(s.getTime() + 60 * 60000), { description: desc });
      ev.removeAllReminders(); ev.addPopupReminder(0); ev.addPopupReminder(60); ev.addPopupReminder(24 * 60);
    } else {
      ev = cal.createAllDayEvent(e.title, new Date(e.date + 'T00:00:00'), { description: desc });
      ev.removeAllReminders(); ev.addPopupReminder(9 * 60);
    }
  });
}

function desinstalar() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Avisos desligados.');
}

function enviarAgora() { enviarResumoDiario(); }

function enviarResumoDiario() {
  const payload = lerOzzy();
  const data = payload.data || {};
  const prefs = Object.assign({ tasks: true, events: true, commercial: true, trends: true, email: '' }, (data.settings || {}).digest || {});
  const to = prefs.email || payload.email;
  const today = Utilities.formatDate(new Date(), OZ.fuso, 'yyyy-MM-dd');
  const addDays = n => Utilities.formatDate(new Date(Date.now() + n * 86400000), OZ.fuso, 'yyyy-MM-dd');

  const sections = [];
  let urgent = 0;
  const alerts = []; // [nível, texto] — vira o assunto e o topo do e-mail
  const tname = t => t.title + (clientName(data, t.clientId) ? ' (' + clientName(data, t.clientId) + ')' : '');

  if (prefs.tasks) {
    const open = (data.tasks || []).filter(t => t.status !== 'Concluído');
    const line = t => `${esc(t.title)} <span style="color:#8d8d92">· ${esc(clientName(data, t.clientId) || 'Interna')} · ${t.due ? fmt(t.due) : 'sem prazo'}</span>`;
    // Prioridades: postagens a programar e prioridade alta nos próximos 2 dias
    const priority = open.filter(t => t.due && t.due <= addDays(2) && (t.type === 'Programar postagem' || t.priority === 'Alta'))
      .sort((a, b) => a.due.localeCompare(b.due));
    urgent += priority.length;
    sections.push(block('\u{2691} Prioridades dos próximos dias', priority.map(t => [t.type === 'Programar postagem' ? 'Postagem' : 'Alta', '#ff5a00', line(t)]), 'Nenhuma postagem ou tarefa urgente nos próximos 2 dias.'));
    // Aprovações paradas
    const waiting = open.filter(t => t.status === 'Aguardando aprovação' && daysAgo(t.sentForApprovalAt || t.updatedAt || t.created) >= 2);
    urgent += waiting.length;
    if (waiting.length) sections.push(block('\u{23F3} Esperando o cliente aprovar', waiting.map(t => ['Cobrar', '#f8b85a', `${esc(t.title)} <span style="color:#8d8d92">· ${esc(clientName(data, t.clientId) || '')} · há ${daysAgo(t.sentForApprovalAt || t.updatedAt || t.created)} dias</span>`]), ''));
    const dated = open.filter(t => t.due && !priority.includes(t));
    const allLate = open.filter(t => t.due && t.due < today).sort((a, b) => a.due.localeCompare(b.due));
    const allToday = open.filter(t => t.due === today);
    const allTomorrow = open.filter(t => t.due === addDays(1));
    allLate.forEach(t => alerts.push([0, `${tname(t)} ficou atrasada (venceu ${fmt(t.due)})`, `Ficou pra trás: ${tname(t)}`]));
    allToday.forEach(t => alerts.push([1, `${tname(t)} vence hoje`, `Hoje é dia de: ${tname(t)}`]));
    allTomorrow.forEach(t => alerts.push([2, `${tname(t)} vence amanhã`, `Amanhã vence: ${tname(t)}`]));
    waiting.forEach(t => alerts.push([3, `Vale cobrar a aprovação de ${tname(t)}`, `Vale cobrar a aprovação de ${tname(t)}`]));
    const late = dated.filter(t => t.due < today);
    const now = dated.filter(t => t.due === today);
    const soon = dated.filter(t => t.due > today && t.due <= addDays(3));
    urgent += late.length + now.length;
    const rows = [
      ...late.map(t => ['Atrasada', '#e76b70', line(t)]),
      ...now.map(t => ['Hoje', '#ff5a00', line(t)]),
      ...soon.map(t => ['Em breve', '#f8b85a', line(t)])
    ];
    sections.push(block('Outras tarefas com prazo', rows, 'Nenhuma outra tarefa para os próximos 3 dias.'));
    // Referências de conteúdo guardadas pelo Telegram (sem prazo): ficam aqui até virarem conteúdo
    const refs = open.filter(t => (t.tags || []).indexOf('referência') >= 0 && !t.due)
      .sort((a, b) => String(a.created || '').localeCompare(String(b.created || '')));
    if (refs.length) {
      const refLine = t => {
        const links = (t.attachments || []).map(a => `<a href="${esc(a.url)}" style="color:#ff8845;text-decoration:none">${esc(a.name || 'link')} \u{2197}</a>`).join(' · ');
        return `${esc(t.title.replace(/^Referência:\s*/, ''))} <span style="color:#8d8d92">· guardada ${ago(t.created)}</span>${links ? '<br>' + links : ''}`;
      };
      sections.push(block('\u{1F4A1} Ideias que você guardou', refs.slice(0, 6).map(t => ['Ideia', '#ff8845', refLine(t)])
        .concat(refs.length > 6 ? [['+', '#ff8845', `e mais ${refs.length - 6} no Ozzy`]] : []), ''));
    }
  }

  if (prefs.events) {
    const evs = (data.events || []).filter(e => e.date === today || e.date === addDays(1))
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const rows = evs.map(e => [e.date === today ? 'Hoje' : 'Amanhã', e.date === today ? '#ff5a00' : '#88a8ff', `${e.time ? esc(e.time) + ' · ' : ''}${esc(e.title)} <span style="color:#8d8d92">· ${esc(e.type || 'Compromisso')}</span>`]);
    urgent += evs.filter(e => e.date === today).length;
    evs.filter(e => e.date === today).forEach(e => alerts.push([1, `Hoje${e.time ? ' às ' + e.time : ''}: ${e.title}`, `Hoje${e.time ? ' às ' + e.time : ''}: ${e.title}`]));
    sections.push(block('Compromissos', rows, 'Nada marcado para hoje e amanhã.'));
  }

  if (prefs.commercial) {
    const leads = payload.leads || [];
    const follow = (data.opportunities || []).filter(o => o.nextContact && o.nextContact <= today && !['Fechado', 'Cancelado'].includes(o.status));
    const rows = [
      ...leads.slice(0, 8).map(l => ['Lead', '#33bd83', `${esc(l.service)} <span style="color:#8d8d92">· #${esc(l.ref)} · ${ago(l.created_at)}</span>`]),
      ...follow.map(o => ['Retorno', '#f8b85a', `${esc(o.name)} <span style="color:#8d8d92">· ${esc(o.status || '')} · marcado para ${fmt(o.nextContact)}</span>`])
    ];
    if (leads.length > 8) rows.push(['+', '#33bd83', `e mais ${leads.length - 8} lead(s) no Ozzy`]);
    urgent += leads.length + follow.length;
    sections.push(block('Comercial: hora de dar retorno', rows, 'Nenhum lead novo e nenhum retorno marcado para hoje.'));
  }

  if (prefs.trends) sections.push(trendsBlock(MEUS_NICHOS));

  const dateLabel = Utilities.formatDate(new Date(), OZ.fuso, "dd/MM");
  alerts.sort((a, b) => a[0] - b[0]);
  // Assunto já diz o principal (dá pra ler sem abrir o e-mail)
  let subject;
  if (alerts.length) {
    const first = alerts[0][2];
    // Só emojis "pequenos" no assunto (o GmailApp quebra os grandes, como 🟠): atrasada ⛔ · resto ☀️
    const icon = alerts[0][0] === 0 ? '\u{26D4}' : '\u{2600}\u{FE0F}';
    subject = `${icon} Bom dia, Matheus! ${first}${alerts.length > 1 ? ` e mais ${alerts.length - 1}` : ''}`;
  } else {
    subject = `\u{2705} Bom dia, Matheus! Tudo em dia hoje (${dateLabel})`;
  }
  const colors = ['#e76b70', '#ff5a00', '#f8b85a', '#f8b85a'];
  const topBox = alerts.length
    ? `<div style="background:#1d1111;border:1px solid #e76b7055;border-radius:16px;padding:18px 22px;margin-bottom:14px"><h2 style="margin:0 0 10px;font-size:16px">O que pede sua atenção hoje</h2>${alerts.map(([lv, txt]) => `<p style="margin:0 0 8px;font-size:15px;font-weight:700;color:${colors[lv]}">${esc(txt)}</p>`).join('')}</div>`
    : `<div style="background:#101a14;border:1px solid #33bd8355;border-radius:16px;padding:18px 22px;margin-bottom:14px"><p style="margin:0;font-size:15px;font-weight:700;color:#33bd83">Dia tranquilo: nada atrasado e nada vencendo hoje ou amanhã. Aproveita!</p></div>`;
  const html = `<div style="background:#0a0a0a;padding:28px 12px;font-family:Inter,Arial,sans-serif;color:#f5f5f5">
    <div style="max-width:620px;margin:0 auto">
      <p style="margin:0;color:#ff5a00;font-size:11px;letter-spacing:.14em;font-weight:800">OZZY · RESUMO DO DIA</p>
      <h1 style="margin:6px 0 6px;font-size:22px;letter-spacing:-.03em">Bom dia, Matheus<span style="color:#ff5a00">!</span></h1>
      <p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#cfcfd2">${alerts.length ? 'Separei o que importa pra você começar o dia sabendo por onde ir.' : 'Separei o resumo do seu dia. Nada urgente por aqui.'}</p>
      ${topBox}
      ${sections.join('')}
      <p style="text-align:center;margin:26px 0 0"><a href="${OZ.appUrl}" style="background:#ff5a00;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;font-size:14px">Abrir o Ozzy</a></p>
      <p style="margin:22px 0 0;font-size:14px;text-align:center;color:#cfcfd2">Bom trabalho hoje! — Ozzy</p>
      <p style="color:#6c6c72;font-size:11px;text-align:center;margin-top:14px">Para mudar o que aparece aqui, vá em Configurações > Avisos por e-mail no Ozzy.</p>
    </div></div>`;
  GmailApp.sendEmail(to, semEmojiGrande(subject), 'Abra este e-mail em um leitor com HTML.', { htmlBody: emojiParaHtml(html), name: 'Ozzy' });
}

/* ---------- Em alta ---------- */
function trendsBlock(niches) {
  const fetchNews = (q, dias, hl, gl, ceid, fontes) => {
    const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:' + dias + 'd') + '&hl=' + hl + '&gl=' + gl + '&ceid=' + ceid;
    const xml = UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText();
    return XmlService.parse(xml).getRootElement().getChild('channel').getChildren('item').map(i => {
      const src = i.getChild('source');
      const srcUrl = src && src.getAttribute('url') ? src.getAttribute('url').getValue() : '';
      const fonte = src ? src.getText() : '';
      let title = i.getChildText('title');
      const cut = title.lastIndexOf(' - ' + fonte);
      if (fonte && cut > 0) title = title.slice(0, cut);
      return { title, link: i.getChildText('link'), fonte, srcUrl };
    }).filter(it => fontes.some(d => it.srcUrl.indexOf(d) >= 0));
  };
  let html = '';
  niches.forEach(n => {
    const seen = {};
    let items = [];
    try { items = fetchNews(n.pt, n.dias, 'pt-BR', 'BR', 'BR:pt-419', FONTES_BR).slice(0, 2); } catch (e) {}
    try {
      fetchNews(n.en, n.dias, 'en-US', 'US', 'US:en', FONTES_EN).slice(0, 3 - items.length).forEach(it => {
        try { it.title = LanguageApp.translate(it.title, 'en', 'pt'); } catch (e) {}
        items.push(it);
      });
    } catch (e) {}
    items = items.filter(it => { const k = it.title.toLowerCase().slice(0, 40); if (seen[k]) return false; seen[k] = 1; return true; });
    if (!items.length) return;
    html += `<p style="margin:14px 0 6px;font-weight:800;font-size:13px;color:#ff8845">${esc(n.nome)}</p>` + items.map(it =>
      `<p style="margin:0 0 7px;font-size:13px;line-height:1.45"><a href="${esc(it.link)}" style="color:#f5f5f5;text-decoration:none">${esc(it.title)}</a> <span style="color:#6c6c72">· ${esc(it.fonte)}</span></p>`).join('');
  });
  if (!html) html = '<p style="color:#8d8d92;font-size:13px">Nada novo no seu nicho nos últimos dias.</p>';
  return `<div style="background:#151516;border:1px solid #29292c;border-radius:16px;padding:20px 22px;margin-bottom:14px"><h2 style="margin:0 0 4px;font-size:16px">Em alta no seu nicho</h2>${html}<p style="margin:12px 0 0;color:#6c6c72;font-size:11px">Só fontes confiáveis (G1, Tecnoblog, Canaltech, Meio &amp; Mensagem, The Verge, TechCrunch…). Manchetes de fora traduzidas.</p></div>`;
}

/* ---------- Utilitários ---------- */
function block(title, rows, emptyText) {
  if (!rows.length) return '';
  const body = rows.length
    ? rows.map(([tag, color, text]) => `<tr><td style="padding:7px 10px 7px 0;vertical-align:top;white-space:nowrap"><span style="background:${color}22;color:${color};border-radius:6px;padding:2px 8px;font-size:11px;font-weight:800">${tag}</span></td><td style="padding:7px 0;font-size:14px;line-height:1.45">${text}</td></tr>`).join('')
    : `<tr><td style="color:#8d8d92;font-size:13px;padding:4px 0">${emptyText}</td></tr>`;
  return `<div style="background:#151516;border:1px solid #29292c;border-radius:16px;padding:20px 22px;margin-bottom:14px"><h2 style="margin:0 0 10px;font-size:16px">${title}</h2><table style="border-collapse:collapse;width:100%">${body}</table></div>`;
}
// O GmailApp estraga emojis fora do plano básico do Unicode (🟠, 💡, 🔥...): viram "������" no Gmail.
// No HTML eles vão como entidade (&#x1F4A1;), que sempre aparece certo; no assunto, saem.
function emojiParaHtml(s) { return String(s).replace(/[\u{10000}-\u{10FFFF}]/gu, c => '&#x' + c.codePointAt(0).toString(16).toUpperCase() + ';'); }
function semEmojiGrande(s) { return String(s).replace(/[\u{10000}-\u{10FFFF}]\u{FE0F}?/gu, '').replace(/\s{2,}/g, ' ').trim(); }
function clientName(data, id) { const c = (data.clients || []).find(x => x.id === id); return c ? c.name : ''; }
function daysAgo(iso) { return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 0; }
function fmt(d) { const [y, m, dd] = String(d).split('-'); return dd && m ? `${dd}/${m}` : String(d); }
function ago(iso) { const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000); return h < 1 ? 'agora há pouco' : h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia(s)`; }
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
