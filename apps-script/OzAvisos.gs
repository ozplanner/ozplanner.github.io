/**
 * OZZY — Avisos no Gmail e na agenda do Google
 * --------------------------------------------------------------
 * Roda na sua conta Google (script.google.com).
 *  - Todo dia às 7h: e-mail com prioridades (postagens a programar, prazos),
 *    aprovações paradas, lembretes, leads e assuntos em alta por nicho.
 *  - A cada 3 horas: copia tarefas com prazo e compromissos para a agenda
 *    "Ozzy" do Google Agenda, com lembrete no celular e por e-mail
 *    (postagens e prioridade alta avisam no dia anterior).
 *
 * Configuração (uma vez):
 *  - Configurações do projeto (⚙) > Propriedades do script > adicionar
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
  fuso: 'America/Recife'
};

const DEFAULT_NICHES = ['Eventos', 'Estética', 'Advocacia', 'Ótica', 'Moda', 'Seguros', 'Topografia', 'Marketing digital'];

function instalar() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['enviarResumoDiario', 'sincronizarAgenda'].includes(t.getHandlerFunction()))
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('enviarResumoDiario').timeBased().everyDays(1).atHour(OZ.hora).inTimezone(OZ.fuso).create();
  ScriptApp.newTrigger('sincronizarAgenda').timeBased().everyHours(3).create();
  sincronizarAgenda();
  Logger.log('Pronto: resumo todo dia por volta das ' + OZ.hora + 'h e agenda "Ozzy" atualizada a cada 3 horas.');
}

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
    const ev = cal.createAllDayEvent((important ? '⚑ ' : '') + t.title + (client ? ' · ' + client : ''), new Date(t.due + 'T00:00:00'),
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
      ev.removeAllReminders(); ev.addPopupReminder(60); ev.addPopupReminder(24 * 60);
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
  const prefs = Object.assign({ tasks: true, events: true, commercial: true, trends: true, niches: DEFAULT_NICHES, email: '' }, (data.settings || {}).digest || {});
  const to = prefs.email || payload.email;
  const today = Utilities.formatDate(new Date(), OZ.fuso, 'yyyy-MM-dd');
  const addDays = n => Utilities.formatDate(new Date(Date.now() + n * 86400000), OZ.fuso, 'yyyy-MM-dd');

  const sections = [];
  let urgent = 0;

  if (prefs.tasks) {
    const open = (data.tasks || []).filter(t => t.status !== 'Concluído');
    const line = t => `${esc(t.title)} <span style="color:#8d8d92">· ${esc(clientName(data, t.clientId) || 'Interna')} · ${t.due ? fmt(t.due) : 'sem prazo'}</span>`;
    // Prioridades: postagens a programar e prioridade alta nos próximos 2 dias
    const priority = open.filter(t => t.due && t.due <= addDays(2) && (t.type === 'Programar postagem' || t.priority === 'Alta'))
      .sort((a, b) => a.due.localeCompare(b.due));
    urgent += priority.length;
    sections.push(block('⚑ Prioridades (até depois de amanhã)', priority.map(t => [t.type === 'Programar postagem' ? 'Postagem' : 'Alta', '#ff5a00', line(t)]), 'Nenhuma postagem para programar ou tarefa urgente nos próximos 2 dias.'));
    // Aprovações paradas
    const waiting = open.filter(t => t.status === 'Aguardando aprovação' && daysAgo(t.sentForApprovalAt || t.updatedAt || t.created) >= 2);
    urgent += waiting.length;
    if (waiting.length) sections.push(block('⏳ Aprovações paradas', waiting.map(t => ['Cobrar', '#f8b85a', `${esc(t.title)} <span style="color:#8d8d92">· ${esc(clientName(data, t.clientId) || '')} · há ${daysAgo(t.sentForApprovalAt || t.updatedAt || t.created)} dias</span>`]), ''));
    const dated = open.filter(t => t.due && !priority.includes(t));
    const late = dated.filter(t => t.due < today);
    const now = dated.filter(t => t.due === today);
    const soon = dated.filter(t => t.due > today && t.due <= addDays(3));
    urgent += late.length + now.length;
    const rows = [
      ...late.map(t => ['Atrasada', '#e76b70', line(t)]),
      ...now.map(t => ['Hoje', '#ff5a00', line(t)]),
      ...soon.map(t => ['Em breve', '#f8b85a', line(t)])
    ];
    sections.push(block('Tarefas e prazos', rows, 'Nenhuma outra tarefa atrasada ou para os próximos 3 dias.'));
  }

  if (prefs.events) {
    const evs = (data.events || []).filter(e => e.date === today || e.date === addDays(1))
      .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    const rows = evs.map(e => [e.date === today ? 'Hoje' : 'Amanhã', e.date === today ? '#ff5a00' : '#88a8ff', `${e.time ? esc(e.time) + ' · ' : ''}${esc(e.title)} <span style="color:#8d8d92">· ${esc(e.type || 'Compromisso')}</span>`]);
    urgent += evs.filter(e => e.date === today).length;
    sections.push(block('Lembretes', rows, 'Nada agendado para hoje e amanhã.'));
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
    sections.push(block('Comercial', rows, 'Nenhum lead novo e nenhum retorno marcado para hoje.'));
  }

  if (prefs.trends) sections.push(trendsBlock(prefs.niches && prefs.niches.length ? prefs.niches : DEFAULT_NICHES));

  const dateLabel = Utilities.formatDate(new Date(), OZ.fuso, "dd/MM");
  const subject = urgent ? `Ozzy · ${urgent} item(ns) pedem sua atenção hoje (${dateLabel})` : `Ozzy · seu resumo de ${dateLabel}`;
  const html = `<div style="background:#0a0a0a;padding:28px 12px;font-family:Inter,Arial,sans-serif;color:#f5f5f5">
    <div style="max-width:620px;margin:0 auto">
      <p style="margin:0;color:#ff5a00;font-size:11px;letter-spacing:.14em;font-weight:800">OZZY · RESUMO DO DIA</p>
      <h1 style="margin:6px 0 22px;font-size:26px;letter-spacing:-.03em">Bom dia, Matheus<span style="color:#ff5a00">.</span></h1>
      ${sections.join('')}
      <p style="text-align:center;margin:26px 0 0"><a href="${OZ.appUrl}" style="background:#ff5a00;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;font-size:14px">Abrir o Ozzy</a></p>
      <p style="color:#6c6c72;font-size:11px;text-align:center;margin-top:22px">Você recebe este e-mail porque ligou os avisos no Ozzy. Para mudar o que aparece, vá em Configurações > Avisos por e-mail.</p>
    </div></div>`;
  GmailApp.sendEmail(to, subject, 'Abra este e-mail em um leitor com HTML.', { htmlBody: html, name: 'Ozzy' });
}

/* ---------- Em alta ---------- */
function trendsBlock(niches) {
  let html = '';
  try {
    const xml = UrlFetchApp.fetch('https://trends.google.com/trending/rss?geo=BR', { muteHttpExceptions: true }).getContentText();
    const items = XmlService.parse(xml).getRootElement().getChild('channel').getChildren('item').slice(0, 8);
    const ht = XmlService.getNamespace('ht', 'https://trends.google.com/trending/rss');
    html += `<p style="margin:0 0 8px;color:#8d8d92;font-size:12px">Buscas em alta no Brasil agora</p><p style="margin:0 0 16px;line-height:2">${items.map(i => {
      const traffic = i.getChild('approx_traffic', ht);
      return `<span style="display:inline-block;background:#1b1b1c;border:1px solid #29292c;border-radius:999px;padding:3px 10px;margin:0 4px 4px 0;font-size:12px">${esc(i.getChildText('title'))}${traffic ? ' <span style="color:#ff8845">' + esc(traffic.getText()) + '</span>' : ''}</span>`;
    }).join('')}</p>`;
  } catch (e) { html += '<p style="color:#8d8d92;font-size:12px">Google Trends indisponível hoje.</p>'; }

  niches.slice(0, 10).forEach(n => {
    try {
      const url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(n + ' when:1d') + '&hl=pt-BR&gl=BR&ceid=BR:pt-419';
      const xml = UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText();
      const items = XmlService.parse(xml).getRootElement().getChild('channel').getChildren('item').slice(0, 3);
      if (!items.length) return;
      html += `<p style="margin:14px 0 6px;font-weight:800;font-size:13px;color:#ff8845">${esc(n)}</p>` + items.map(i =>
        `<p style="margin:0 0 6px;font-size:13px;line-height:1.45"><a href="${esc(i.getChildText('link'))}" style="color:#f5f5f5;text-decoration:none">${esc(i.getChildText('title'))}</a></p>`).join('');
    } catch (e) { /* nicho sem notícias hoje */ }
  });
  return `<div style="background:#151516;border:1px solid #29292c;border-radius:16px;padding:20px 22px;margin-bottom:14px"><h2 style="margin:0 0 12px;font-size:16px">Em alta nos seus nichos</h2>${html}<p style="margin:12px 0 0;color:#6c6c72;font-size:11px">Ideias de pauta: assuntos que as pessoas estão buscando e lendo hoje.</p></div>`;
}

/* ---------- Utilitários ---------- */
function block(title, rows, emptyText) {
  const body = rows.length
    ? rows.map(([tag, color, text]) => `<tr><td style="padding:7px 10px 7px 0;vertical-align:top;white-space:nowrap"><span style="background:${color}22;color:${color};border-radius:6px;padding:2px 8px;font-size:11px;font-weight:800">${tag}</span></td><td style="padding:7px 0;font-size:14px;line-height:1.45">${text}</td></tr>`).join('')
    : `<tr><td style="color:#8d8d92;font-size:13px;padding:4px 0">${emptyText}</td></tr>`;
  return `<div style="background:#151516;border:1px solid #29292c;border-radius:16px;padding:20px 22px;margin-bottom:14px"><h2 style="margin:0 0 10px;font-size:16px">${title}</h2><table style="border-collapse:collapse;width:100%">${body}</table></div>`;
}
function clientName(data, id) { const c = (data.clients || []).find(x => x.id === id); return c ? c.name : ''; }
function daysAgo(iso) { return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 0; }
function fmt(d) { const [y, m, dd] = String(d).split('-'); return dd && m ? `${dd}/${m}` : String(d); }
function ago(iso) { const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600000); return h < 1 ? 'agora há pouco' : h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia(s)`; }
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
