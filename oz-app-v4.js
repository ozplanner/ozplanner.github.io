(() => {
'use strict';
const STORAGE='oz-planner-preview-v1';
function getTheme(){return document.documentElement.dataset.theme==='light'?'light':'dark'}
function setTheme(theme){
 if(theme!=='dark'&&theme!=='light')return;
 document.documentElement.dataset.theme=theme;
 const meta=document.querySelector('#browser-theme-color');if(meta)meta.content=theme==='light'?'#f6f2e8':'#0a0a0a';
 try{localStorage.setItem('oz-planner-theme',theme)}catch(e){}
 if(page==='settings')render();
}

 const OPPORTUNITY_STAGES=['Novo contato','Proposta enviada','Negociação','Fechado','Cancelado'];
 let commercialSearch='',commercialFilters=false;
let persistenceMode='demo';
let cloudUser=null;
const statuses=['A fazer','Em andamento','Aguardando gravação','Aguardando aprovação','Ajustes','Concluído'];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Date().toISOString().slice(0,10);
const dateLabel=d=>d?new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR',{day:'2-digit',month:'short',year:'numeric'}):'Sem prazo';
const shortDate=d=>d?new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR',{day:'2-digit',month:'short'}):'—';
const monthLabel=d=>new Date(d+'T12:00:00').toLocaleDateString('pt-BR',{month:'long',year:'numeric'});
const uid=()=> (globalThis.crypto?.randomUUID?.()||String(Date.now())+Math.random().toString(36).slice(2));
const INITIAL={companies:[{id:'komunica',name:'Komunica Mais',color:'#5776ec',archived:false},{id:'sozza',name:'SOZZA STUDIO',color:'#ff5a00',archived:false}],clients:[],batches:[],tasks:[],events:[],opportunities:[],quotes:[],catalogs:{},settings:{}};
let db;let activeOrg='all',page='dashboard',openedBatch=null,openedClient=null,monthOffset=0,search='',statusFilter='all';
const $=q=>document.querySelector(q);const $$=q=>[...document.querySelectorAll(q)];
function load(){try{const data=JSON.parse(localStorage.getItem(STORAGE));if(data&&Array.isArray(data.companies)&&Array.isArray(data.clients)&&Array.isArray(data.batches)&&Array.isArray(data.tasks)&&Array.isArray(data.events))return normalizeData(data);}catch(e){}return normalizeData(structuredClone(INITIAL))}
function save(){if(persistenceMode==='cloud'){window.OZCloud?.save(db);return;}try{localStorage.setItem(STORAGE,JSON.stringify(db));}catch(e){toast('Não foi possível salvar neste navegador.')}}
function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3300)}
function orgName(id){return db.companies.find(o=>o.id===id)?.name||'Empresa removida'}
function orgColor(id){return db.companies.find(o=>o.id===id)?.color||'#ff5a00'}
function companyAvatar(c,kind=''){const src=String(c?.avatar||'');return src.startsWith('data:image/')?`<img class="company-avatar ${kind}" src="${esc(src)}" alt="Imagem de ${esc(c.name)}">`:`<span class="row-symbol" style="color:${esc(c?.color||'#ff5a00')}">▥</span>`;}
function safeLink(value){try{const u=new URL(value);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}}
function attachmentLinks(x){let links=Array.isArray(x?.attachments)?x.attachments:[];if(x?.link&&!links.some(z=>z.url===x.link))links=[...links,{name:'Arquivo da entrega',url:x.link}];const result=links.map(a=>{let url=safeLink(a.url);return url?`<a class="attachment-item" href="${esc(url)}" target="_blank" rel="noopener noreferrer">↗ ${esc(a.name||'Abrir arquivo')}</a>`:''}).join('');return result?`<div class="attachment-list">${result}</div>`:'';}
function attachmentsField(x){const links=Array.isArray(x?.attachments)?x.attachments:[];if(x?.link&&!links.some(l=>l.url===x.link))links.push({name:'Arquivo da entrega',url:x.link});return `<div class="form-field wide"><label for="f-attachmentsText">Anexos do Google Drive (ou outros links)</label><textarea name="attachmentsText" id="f-attachmentsText" rows="4" placeholder="Roteiros | https://drive.google.com/...&#10;Vídeo final | https://drive.google.com/...">${esc(links.map(a=>(a.name||'Arquivo')+' | '+a.url).join('\n'))}</textarea><span class="help">Um arquivo por linha, no formato Nome | URL. Os arquivos ficam no Drive; o Ozzy salva somente os links. Configure o compartilhamento no Google Drive.</span></div>`;}
function parseAttachments(raw){if(!String(raw||'').trim())return [];const lines=String(raw).split(/\r?\n/).map(x=>x.trim()).filter(Boolean);if(lines.length>30)throw new Error('Limite de 30 anexos por registro.');return lines.map((line,i)=>{const cut=line.indexOf('|');const name=cut>=0?line.slice(0,cut).trim():`Arquivo ${i+1}`;const url=(cut>=0?line.slice(cut+1):line).trim();if(!safeLink(url))throw new Error(`Link inválido na linha ${i+1}. Use https://`);return {name:name.slice(0,90)||`Arquivo ${i+1}`,url};});}
function dataValid(data){return data&&['companies','clients','batches','tasks','events'].every(k=>Array.isArray(data[k]));}
function checklistField(x){const items=Array.isArray(x?.checklist)?x.checklist:[];return `<div class="form-field wide"><label for="f-checklistText">Checklist da entrega</label>${items.length?`<div class="checklist-form">${items.map((it,i)=>`<label class="checklist-line"><input type="checkbox" name="checkItem_${i}" ${it.done?'checked':''}><span>${esc(it.label)}</span></label>`).join('')}</div>`:''}<textarea name="checklistText" id="f-checklistText" rows="4" placeholder="Separar material&#10;Cortar os melhores takes&#10;Revisar legendas">${esc(items.map(it=>it.label).join('\n'))}</textarea><span class="help">Uma etapa por linha. Salve e reabra para marcar cada etapa concluída.</span></div>`;}
function checklistProgress(x){const l=Array.isArray(x?.checklist)?x.checklist:[];return l.length?`<small class="checklist-indicator">✓ ${l.filter(z=>z.done).length}/${l.length} etapas</small>`:'';}

function clientName(id){return db.clients.find(o=>o.id===id)?.name||'Sem cliente'}
function batchName(id){return db.batches.find(o=>o.id===id)?.title||'Sem lote'}
function inOrg(x){return activeOrg==='all'||x.companyId===activeOrg}
function companyList(){return db.companies.filter(x=>!x.archived)}
function batches(){return db.batches.filter(x=>inOrg(x))}
function tasks(){return db.tasks.filter(x=>inOrg(x))}
function events(){return db.events.filter(x=>inOrg(x))}
 function opportunities(){return (db.opportunities||[]).filter(x=>inOrg(x))}
function progress(batchId){const list=db.tasks.filter(t=>t.batchId===batchId);const goal=Math.max(list.length,Number(db.batches.find(b=>b.id===batchId)?.targetCount)||0);const done=list.filter(t=>t.status==='Concluído').length;return {done,total:goal,pct:goal?Math.round(done/goal*100):0}}
function statusClass(s){return s==='Concluído'?'green':s==='Aguardando aprovação'?'yellow':s==='Ajustes'?'red':s==='Em andamento'?'orange':s==='Aguardando gravação'?'blue':''}
function badge(status){return `<span class="chip ${statusClass(status)}">${esc(status||'A fazer')}</span>`}
function empty(icon,title,description,button='',action=''){return `<div class="empty"><div class="empty-icon">${icon}</div><h3>${esc(title)}</h3><p>${esc(description)}</p>${button?`<button class="btn" data-action="${action}">＋ ${esc(button)}</button>`:''}</div>`}
function button(action,label,secondary=false){return `<button class="btn ${secondary?'secondary':''}" data-action="${action}">${label}</button>`}
function setHeader(title,desc,eyebrow,actions=''){ $('#breadcrumb-current').textContent=title;$('#page-title').innerHTML=esc(title)+'<span class="orange-dot">.</span>';$('#page-subtitle').textContent=desc;$('#page-eyebrow').textContent=eyebrow;$('#page-actions').innerHTML=actions;}
function renderOrgPicker(){const c=db.companies.find(o=>o.id===activeOrg);$('#selected-org-name').textContent=c?.name||'Todas as empresas';$('#selected-org-sub').textContent=c?'Espaço selecionado':'Visão consolidada';$('#selected-org-dot').style.background=c?.color||'linear-gradient(140deg,#ff5a00,#ffb36a)';$('#selected-org-dot').style.backgroundImage=c?.avatar?`url("${c.avatar}")`:'none';$('#selected-org-dot').style.backgroundSize='cover';$('#selected-org-dot').style.backgroundPosition='center';$('#selected-org-dot').style.width=c?.avatar?'24px':'12px';$('#selected-org-dot').style.height=c?.avatar?'24px':'12px';$('#org-menu').innerHTML=`<button class="org-option ${activeOrg==='all'?'active':''}" data-org="all"><span class="org-dot"></span>Todas as empresas</button>`+companyList().map(o=>`<button class="org-option ${activeOrg===o.id?'active':''}" data-org="${esc(o.id)}">${o.avatar?`<img class="company-avatar" style="width:19px;height:19px;border-radius:5px" src="${esc(o.avatar)}" alt="">`:`<span class="org-dot" style="background:${esc(o.color)}"></span>`}${esc(o.name)}</button>`).join('')+`<button class="org-option add" data-action="company-new">＋ Adicionar empresa</button>`;}
function switchPage(name){page=name;openedBatch=null;openedClient=null;monthOffset=0;search='';statusFilter='all';$$('.nav-link').forEach(n=>n.classList.toggle('active',n.dataset.page===name));$('#org-menu').classList.add('hidden');$('#org-picker').setAttribute('aria-expanded','false');$('#sidebar').classList.remove('open');$('#sidebar-backdrop').classList.remove('show');render();history.replaceState(null,'','#'+name);window.scrollTo({top:0,behavior:'smooth'})}
function render(){clientLifecycle(db);document.body.classList.toggle('commercial-view',page==='commercial');renderOrgPicker();const cfg={commercial:['Da conversa ao projeto.','Arraste os cartões ou use “Mover para” quando a coluna de destino não estiver visível.','CRM DE OPORTUNIDADES',button('opportunity-new','＋ Nova oportunidade')],dashboard:['Visão geral','Acompanhe suas prioridades e o andamento das produções.','SEU ESPAÇO DE TRABALHO',button('task-new','＋ Nova tarefa')],batches:['Lotes de produção','Organize as entregas de cada cliente por período ou projeto.','PRODUÇÃO',button('batch-new','＋ Novo lote')],tasks:['Tarefas','Tudo o que precisa ser feito, por cliente. Arraste entre as colunas para mudar o status.','PRODUÇÃO',button('task-new','＋ Nova tarefa')],calendar:['Calendário','Planeje gravações, reuniões e prazos em um só lugar.','AGENDA',button('event-new','＋ Novo compromisso')],clients:['Clientes','Organize os clientes vinculados às suas empresas.','RELACIONAMENTO',button('client-new','＋ Novo cliente')],companies:['Empresas','Gerencie os espaços de trabalho da sua operação.','CONFIGURAÇÕES DE ESPAÇO',button('company-new','＋ Nova empresa')],settings:['Configurações','Aparência, conta, backup e avisos por e-mail.','PREFERÊNCIAS',''],leads:['Leads do site','Cada clique nos botões de WhatsApp do site da Sōzza Studio aparece aqui.','WHATSAPP · SITE',button('lead-refresh','↻ Atualizar',true)+button('wa-biolink','Link para a bio')],quotes:['Orçamentos','Monte pacotes personalizados e veja o valor na hora.','CALCULADORA DE PACOTES',button('catalog-edit','✎ Tabela de preços',true)]}[page];setHeader(...cfg);$('#page-content').innerHTML=({commercial:renderCommercial,dashboard:renderDashboard,batches:()=>openedBatch?renderBatchDetail():renderBatches(),tasks:renderTasks2,calendar:renderCalendar,clients:()=>openedClient?renderClientDetail2():renderClients(),companies:renderCompanies,settings:renderSettings,leads:renderLeads,quotes:renderQuotes})[page]();bindCardGlow();if(page==='dashboard')renderLiquid();if(page==='commercial')bindCommercialDrag();if(page==='tasks')bindKanban();}

 function renderCommercial(){
  const filtered=opportunities().filter(o=>`${o.name||''} ${o.contact||''} ${o.service||''}`.toLowerCase().includes(commercialSearch.toLowerCase()));
  return `<section class="commercial-intro"><div class="commercial-board-toolbar"><strong>Arraste um cartão para outra etapa ou use “Mover para”.</strong><div class="commercial-toolbar-right"><span>${filtered.length} oportunidade(s)</span><input type="search" class="commercial-search" data-commercial-search value="${esc(commercialSearch)}" placeholder="Buscar oportunidades..." aria-label="Buscar oportunidades"></div></div></section><div class="commercial-board">${OPPORTUNITY_STAGES.map(stage=>{const items=filtered.filter(x=>(x.status||'Novo contato')===stage);return `<section class="commercial-column" data-drop-stage="${esc(stage)}"><div class="commercial-column-header"><strong>${esc(stage)}</strong><span>${items.length}</span></div><div class="commercial-column-body">${items.map(o=>`<article class="commercial-op-card" draggable="true" data-drag-opportunity="${esc(o.id)}" data-openopportunity="${esc(o.id)}" tabindex="0" role="button" aria-label="Editar oportunidade ${esc(o.name)}"><div class="commercial-op-head"><span class="commercial-op-icon">${esc((o.name||'O').slice(0,1).toUpperCase())}</span><strong>${esc(o.name)}</strong></div><small>${esc(o.service||'Serviço não informado')}</small><div class="commercial-op-meta"><span>${esc(orgName(o.companyId))}</span><b>${Number(o.value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</b></div>${waButton(o.contact,greeting(o.name))}<label class="commercial-move-label" for="stage-${esc(o.id)}">Mover para</label><select class="commercial-stage-select" id="stage-${esc(o.id)}" data-opportunity-move="${esc(o.id)}" aria-label="Mover ${esc(o.name)} para etapa">${OPPORTUNITY_STAGES.map(s=>`<option value="${esc(s)}" ${s===(o.status||'Novo contato')?'selected':''}>${esc(s)}</option>`).join('')}</select>${o.status==='Fechado'&&!o.convertedClientId?`<button type="button" class="commercial-convert" data-action="convert-opportunity" data-convert-id="${esc(o.id)}">Cadastrar como cliente →</button>`:''}${o.convertedClientId?'<span class="commercial-converted">✓ Vinculado a cliente</span>':''}</article>`).join('')}<button class="commercial-add" type="button" data-new-opportunity-stage="${esc(stage)}"><span>＋</span><small>Adicionar oportunidade</small></button></div></section>`}).join('')}</div>`;
 }
 function bindCommercialDrag(){
   $$('.commercial-op-card').forEach(card=>{
     card.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',card.dataset.dragOpportunity);e.dataTransfer.effectAllowed='move';card.classList.add('dragging')});
     card.addEventListener('dragend',()=>card.classList.remove('dragging'));
   });
   $$('.commercial-column').forEach(col=>{
     col.addEventListener('dragover',e=>{e.preventDefault();col.classList.add('drag-over')});
     col.addEventListener('dragleave',e=>{if(!col.contains(e.relatedTarget))col.classList.remove('drag-over')});
     col.addEventListener('drop',e=>{e.preventDefault();col.classList.remove('drag-over');const id=e.dataTransfer.getData('text/plain');moveOpportunity(id,col.dataset.dropStage)});
   });
 }
 function moveOpportunity(id,stage){
   const o=(db.opportunities||[]).find(x=>x.id===id);
   if(!o||!OPPORTUNITY_STAGES.includes(stage))return;
   if(o.status===stage)return;
   o.status=stage;o.updatedAt=new Date().toISOString();const nc=stage==='Fechado'?clientFromOpportunity(db,o,true):null;save();$('#page-content').innerHTML=renderCommercial();bindCommercialDrag();toast(nc?`Fechado! ${o.name} já está em Clientes (${clientKindOf(nc)}).`:'Oportunidade movida para '+stage+'.');
 }
 function opportunityForm(id=null,stage='Novo contato'){
   const x=(db.opportunities||[]).find(o=>o.id===id);editId=x?.id||null;
   const comps=companyList();if(!comps.length){toast('Cadastre uma empresa primeiro.');return}
   const company=x?.companyId||(activeOrg!=='all'?activeOrg:comps[0].id);
   const f=field('Nome do cliente ou empresa','name',x?.name||'','text','required maxlength="110"')+
     selectField('Empresa responsável','companyId',options(comps,company),company,'required')+
     field('Contato / WhatsApp','contact',x?.contact||'','text','maxlength="160"')+
     field('Serviço de interesse','service',x?.service||'','text','maxlength="160"')+
     field('Valor estimado (R$)','value',x?.value||'','number','min="0" step="0.01"')+
     field('Próximo contato','nextContact',x?.nextContact||'','date')+
     selectField('Etapa','status',OPPORTUNITY_STAGES.map(s=>`<option value="${esc(s)}" ${s===(x?.status||stage)?'selected':''}>${esc(s)}</option>`).join(''),x?.status||stage)+
     textArea('Observações','notes',x?.notes||'');
   formWrap('opportunity',x?'Editar oportunidade':'Nova oportunidade',f,!!x,!!x);
   if(x&&x.status==='Fechado'&&!x.convertedClientId){const actions=$('#entry-form .form-actions > div:last-child');actions?.insertAdjacentHTML('afterbegin','<button type="button" class="btn secondary" data-action="opportunity-convert">Cadastrar como cliente</button>')}
 }
 function convertOpportunity(id){
   const opportunity=(db.opportunities||[]).find(o=>o.id===id);if(!opportunity||opportunity.status!=='Fechado')return;
   if(opportunity.convertedClientId){toast('Esta oportunidade já foi vinculada a um cliente.');return}
   if(!confirm(`Criar um cliente para "${opportunity.name}"? O cadastro será vinculado à empresa da oportunidade.`))return;
   const name=String(opportunity.name||'').trim();if(!name)return;
   const existing=db.clients.find(c=>c.companyId===opportunity.companyId&&c.name.trim().toLowerCase()===name.toLowerCase());
   if(existing){if(!confirm('Já existe um cliente com este nome nessa empresa. Deseja vincular a oportunidade a esse cliente?'))return;opportunity.convertedClientId=existing.id}
   else{const record={id:uid(),name,companyId:opportunity.companyId,contact:opportunity.contact||'',services:opportunity.service||'',contract:'A definir',notes:opportunity.notes||'',created:new Date().toISOString(),attachments:[]};db.clients.push(record);opportunity.convertedClientId=record.id}
   opportunity.updatedAt=new Date().toISOString();save();closeModal();render();toast('Oportunidade vinculada ao cliente.');
 }

function renderDashboard(){const ts=tasks(),bs=batches(),pending=ts.filter(t=>t.status!=='Concluído').length,late=ts.filter(t=>t.status!=='Concluído'&&t.due&&t.due<today()).length,approval=ts.filter(t=>t.status==='Aguardando aprovação').length,completed=ts.filter(t=>t.status==='Concluído'&&String(t.completedAt||t.created||'').slice(0,7)===today().slice(0,7)).length;const upcoming=[...ts.filter(t=>t.due&&t.status!=='Concluído').map(t=>({...t,kind:'task'})),...events().filter(e=>e.date).map(e=>({...e,due:e.date,kind:'event'}))].sort((a,b)=>a.due.localeCompare(b.due)).slice(0,5);return `<div class="kpis reveal">${[['Demandas pendentes',pending,'◷','Aguardando conclusão'],['Atrasadas',late,'!','Prazo ultrapassado'],['Em aprovação',approval,'◎','Aguardando retorno'],['Concluídas',completed,'✓','Neste mês']].map(x=>`<div class="metric"><div class="metric-label">${x[0]}<span class="metric-icon">${x[2]}</span></div><div class="metric-value">${x[1]}</div><div class="metric-foot">${x[3]}</div></div>`).join('')}</div>${commercialStrip()}<div class="grid-layout"><div>${dashboardTasksPanel()}</div><div><div class="panel reveal"><div class="panel-title"><h2>Próximos prazos</h2><button class="muted-link" data-navpage="calendar">Calendário →</button></div>${upcoming.length?`<div class="list-rows">${upcoming.map(t=>`<div class="list-row"><div class="row-main"><div class="row-symbol">${t.kind==='event'?'▦':'✓'}</div><div class="row-text"><b>${esc(t.title)}</b><small>${t.kind==='event'?'Compromisso':esc(clientName(t.clientId))}</small></div></div><span class="small-date">${shortDate(t.due)}</span></div>`).join('')}</div>`:empty('◷','Tudo em dia','Os próximos prazos e compromissos aparecerão aqui.')}</div><div class="panel reveal"><div class="panel-title"><h2>Empresas ativas</h2><button class="muted-link" data-navpage="companies">Gerenciar →</button></div><div class="list-rows">${companyList().filter(c=>activeOrg==='all'||c.id===activeOrg).map(c=>`<div class="list-row"><div class="row-main">${companyAvatar(c)}<div class="row-text"><b>${esc(c.name)}</b><small>${db.clients.filter(x=>x.companyId===c.id).length} clientes · ${db.tasks.filter(x=>x.companyId===c.id&&x.status!=='Concluído').length} tarefas abertas</small></div></div></div>`).join('')}</div></div></div></div>`}
function renderBatches(){let bs=batches().filter(b=>`${b.title} ${clientName(b.clientId)}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>(b.created||'').localeCompare(a.created||''));return `<div class="toolbar"><input class="field-control search-input" data-search placeholder="Buscar lote ou cliente..." value="${esc(search)}"><span class="chip">${bs.length} lote(s)</span></div>${bs.length?`<div class="batches-grid reveal">${bs.map(b=>{let p=progress(b.id);return `<article class="data-card" data-openbatch="${esc(b.id)}" tabindex="0" role="button"><div class="card-top"><span class="overline"><span style="color:${esc(orgColor(b.companyId))}">●</span> ${esc(orgName(b.companyId))}</span>${badge(b.status||'Em andamento')}</div><h3>${esc(b.title)}</h3><p>${esc(clientName(b.clientId))} · ${esc(b.period||'Produção avulsa')}</p><div class="bar-label"><span>Progresso</span><span>${p.pct}%</span></div><div class="progressbar"><span style="width:${p.pct}%"></span></div><div class="card-end"><span>${p.done} de ${p.total} entregas</span><strong>${shortDate(b.due)}</strong></div></article>`}).join('')}</div>`:empty('▤',search?'Nenhum resultado':'Ainda não há lotes','Os lotes reúnem as entregas de cada período ou projeto.','Criar novo lote','batch-new')}`}
function renderBatchDetail(){const b=db.batches.find(x=>x.id===openedBatch);if(!b){openedBatch=null;return renderBatches()}let p=progress(b.id),list=db.tasks.filter(t=>t.batchId===b.id);return `<button class="back-link" data-action="back-batches">← Voltar aos lotes</button><div class="panel reveal"><div class="batch-head"><div><p class="eyebrow">${esc(orgName(b.companyId))} · ${esc(b.period||'PROJETO AVULSO')}</p><h2>${esc(b.title)}</h2><p class="batch-note">${esc(b.description||'Adicione entregas para organizar este lote.')}</p><div class="batch-info"><span>Cliente: ${esc(clientName(b.clientId))}</span><span>Prazo: ${dateLabel(b.due)}</span><span>${p.done}/${p.total} concluídas</span></div></div>${button('batch-edit','Editar lote',true)}</div>${attachmentLinks(b)}<div class="bar-label"><span>Progresso do lote</span><span>${p.pct}%</span></div><div class="progressbar"><span style="width:${p.pct}%"></span></div></div><div class="panel-title" style="margin-top:29px"><h2>Entregas do lote (${list.length})</h2>${button('task-new','＋ Nova entrega')}</div>${list.length?`<div class="stage-board reveal">${[['A fazer','Roteiro','Aguardando gravação'],['Em edição ou criação'],['Aguardando aprovação','Ajustes'],['Concluído']].map((group,i)=>`<div class="stage-column"><div class="stage-title">${['Planejamento','Produção','Revisão','Concluído'][i]} <span class="stage-count">${list.filter(t=>group.includes(t.status)).length}</span></div>${list.filter(t=>group.includes(t.status)).map(t=>`<div class="stage-task" data-opentask="${esc(t.id)}"><b>${esc(t.title)}</b><small>${esc(t.type||'Entrega')} · ${dateLabel(t.due)}</small>${badge(t.status)}${checklistProgress(t)}${attachmentLinks(t)}</div>`).join('')||'<p style="color:#777;font-size:11px">Nenhuma entrega</p>'}</div>`).join('')}</div>`:empty('✓','Lote criado!','Cadastre as entregas que fazem parte desta produção.','Adicionar entrega','task-new')}`}
function renderTasks(){let list=tasks().filter(t=>(statusFilter==='all'||t.status===statusFilter)&&`${t.title} ${clientName(t.clientId)} ${batchName(t.batchId)}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));return `<div class="toolbar"><input class="field-control search-input" data-search value="${esc(search)}" placeholder="Buscar entrega, cliente ou lote..."><select class="field-control" data-statusfilter><option value="all">Todos os status</option>${statuses.map(x=>`<option value="${esc(x)}" ${statusFilter===x?'selected':''}>${esc(x)}</option>`).join('')}</select><span class="chip">${list.length} entrega(s)</span></div>${list.length?`<div class="table-wrap reveal"><table><thead><tr><th>Entrega</th><th>Cliente / lote</th><th>Prazo</th><th>Prioridade</th><th>Status</th><th></th></tr></thead><tbody>${list.map(t=>`<tr class="clickable" data-opentask="${esc(t.id)}"><td><div class="task-name">${esc(t.title)}</div><small style="color:#818188">${esc(t.type||'Entrega')}</small></td><td>${esc(clientName(t.clientId))}<br><small style="color:#818188">${esc(batchName(t.batchId))}</small></td><td>${dateLabel(t.due)}</td><td><span class="chip ${t.priority==='Alta'?'red':''}">${esc(t.priority||'Normal')}</span></td><td>${badge(t.status)}</td><td>↗</td></tr>`).join('')}</tbody></table></div>`:empty('☷',search||statusFilter!=='all'?'Nenhuma entrega encontrada':'Nenhuma entrega cadastrada','Para adicionar entregas, comece criando um lote de produção.','Novo lote','batch-new')}`}
function renderClients(){let list=db.clients.filter(c=>inOrg(c)&&!!c.archived===showArchivedClients&&c.name.toLowerCase().includes(search.toLowerCase()));return `<div class="toolbar"><input class="field-control search-input" placeholder="Buscar clientes..." data-search value="${esc(search)}"><span class="chip">${list.length} cliente(s)${showArchivedClients?' arquivado(s)':''}</span>${archivedToggle()}</div>${list.length?`<div class="entity-grid reveal">${list.map(c=>`<article class="data-card" data-openclient="${esc(c.id)}" tabindex="0" role="button" aria-label="Abrir ficha de ${esc(c.name)}"><div class="card-top"><div class="row-symbol">${esc(c.name.slice(0,2).toUpperCase())}</div>${clientBadge(c)}</div><h3>${esc(c.name)}</h3><p>${esc(orgName(c.companyId))}</p><div class="card-end"><span>${db.tasks.filter(t=>t.clientId===c.id&&t.status!=='Concluído').length} tarefa(s) aberta(s)</span><strong>Abrir ficha ↗</strong></div></article>`).join('')}</div>`:empty('♙','Nenhum cliente cadastrado','Cadastre clientes e vincule cada um à empresa correspondente.','Adicionar cliente','client-new')}`}
const workflowSteps=[['roteirosCriados','Roteiros do mês produzidos'],['roteirosEnviados','Roteiros enviados ao cliente'],['roteirosAprovados','Roteiros aprovados'],['gravacaoRealizada','Gravação realizada'],['edicaoFinalizada','Edição finalizada'],['materialEnviado','Material final enviado'],['aprovacaoFinal','Material final aprovado']];
function renderClientDetail(){const c=db.clients.find(x=>x.id===openedClient);if(!c){openedClient=null;return renderClients()}const bs=db.batches.filter(b=>b.clientId===c.id).sort((a,b)=>(b.created||'').localeCompare(a.created||''));return `<button class="back-link" data-action="back-clients">← Voltar aos clientes</button><section class="panel reveal"><div class="batch-head"><div><p class="eyebrow">${esc(orgName(c.companyId))} · FICHA DO CLIENTE</p><h2>${esc(c.name)}</h2><p class="batch-note">${esc(c.services||'Serviços não informados')} · ${esc(c.contract||'Contrato não informado')}</p><div class="batch-info"><span>${esc(c.contact||'Contato não informado')}</span>${waButton(c.contact,greeting(c.name),'Conversar')}<span>${bs.length} lote(s) cadastrado(s)</span></div></div><div class="client-action-row">${button('client-edit','Editar cliente',true)}${button('client-newbatch','＋ Novo lote')}</div></div>${c.notes?`<p class="batch-note">${esc(c.notes)}</p>`:''}</section><section class="panel reveal"><div class="panel-title"><h2>Arquivos e links do cliente</h2>${button('client-edit','＋ Gerenciar anexos',true)}</div>${attachmentLinks(c)||'<p class="batch-note">Nenhum link cadastrado. Adicione links de pastas, roteiros e materiais no botão acima.</p>'}<p class="form-note">Arquivos hospedados no Google Drive. O Ozzy guarda somente os links e respeita as permissões do Drive.</p></section><div class="panel-title" style="margin-top:30px"><h2>Acompanhamento por mês / lote (${bs.length})</h2>${button('client-newbatch','＋ Novo lote')}</div>${bs.length?bs.map(b=>{const done=workflowSteps.filter(([id])=>b.workflow?.[id]===true).length;const p=progress(b.id);return `<section class="panel client-workflow-panel reveal"><div class="client-batch-head"><div><p class="eyebrow">${esc(b.period||'PRODUÇÃO AVULSA')}</p><h3>${esc(b.title)}</h3><p class="batch-note">${p.done} de ${p.total} entregas concluídas · Prazo: ${dateLabel(b.due)}</p></div><button class="btn secondary" data-openbatch="${esc(b.id)}">Ver lote de produção ↗</button></div><div class="client-workflow-progress"><span>Etapas do acompanhamento</span><strong>${done}/${workflowSteps.length}</strong></div><div class="progressbar"><span style="width:${done/workflowSteps.length*100}%"></span></div><div class="client-checkgrid">${workflowSteps.map(([key,label])=>`<label class="client-check"><input type="checkbox" data-workflow-batch="${esc(b.id)}" data-workflow-step="${key}" ${b.workflow?.[key]===true?'checked':''}><span>${esc(label)}</span></label>`).join('')}</div>${attachmentLinks(b)}</section>`}).join(''):empty('▤','Nenhum lote para este cliente','Crie um lote mensal para acompanhar roteiros, gravação, edição e aprovações.','Criar lote','client-newbatch')}`}

function renderCompanies(){let list=db.companies;return `<div class="entity-grid reveal">${list.map(c=>`<article class="data-card" data-opencompany="${esc(c.id)}"><div class="card-top">${companyAvatar(c,"company-card-avatar")}<span class="chip ${c.archived?'':'green'}">${c.archived?'Arquivada':'Ativa'}</span></div><h3>${esc(c.name)}</h3><p>Espaço de trabalho</p><div class="card-end"><span>${db.clients.filter(x=>x.companyId===c.id).length} clientes · ${db.tasks.filter(x=>x.companyId===c.id&&x.status!=='Concluído').length} tarefas abertas</span><strong>Editar ↗</strong></div></article>`).join('')}</div>`}
function renderSettings(){const online=persistenceMode==='cloud';const email=cloudUser?.email||'Conta de demonstração';return `<section class="panel reveal theme-settings-panel"><div class="panel-title"><h2>Aparência</h2><span class="chip">Preferência deste dispositivo</span></div><p class="batch-note">Escolha como o Ozzy aparece neste navegador. O tema escuro é o padrão.</p><div class="theme-options" role="group" aria-label="Tema do aplicativo"><button type="button" class="theme-option ${getTheme()==='dark'?'selected':''}" data-set-theme="dark" aria-pressed="${getTheme()==='dark'}"><span class="theme-preview theme-preview-dark"><i></i><i></i><i></i></span><strong>Escuro</strong><small>Padrão do Ozzy</small></button><button type="button" class="theme-option ${getTheme()==='light'?'selected':''}" data-set-theme="light" aria-pressed="${getTheme()==='light'}"><span class="theme-preview theme-preview-light"><i></i><i></i><i></i></span><strong>Claro</strong><small>Interface suave e iluminada</small></button></div></section><div class="grid-layout"><div><div class="panel reveal"><div class="panel-title"><h2>${online?'Dados sincronizados':'Modo demonstração'}</h2><span class="chip ${online?'green':'yellow'}">${online?'Supabase conectado':'Somente este navegador'}</span></div><p class="batch-note">${online?'Seus dados são salvos no Supabase, protegidos por autenticação Google e políticas de acesso no banco.':'Os dados da demonstração ficam somente neste navegador. Entre com sua conta Google após configurar o Supabase para sincronizar dispositivos.'}</p><div class="section-tools" style="margin-top:20px">${button('export-data','↓ Exportar backup JSON',true)}${button('import-data','↑ Importar backup JSON',true)}</div><input type="file" id="import-json" accept="application/json,.json" class="hidden"><p class="form-note">Exporte cópias periódicas. Um backup JSON não inclui os próprios arquivos do Drive, apenas os links cadastrados.</p></div></div><div><div class="panel reveal"><div class="panel-title"><h2>Conta e acesso</h2><span class="chip ${online?'green':'yellow'}">${online?'Google autenticado':'Demonstração'}</span></div><p class="batch-note">${esc(email)}. ${online?'Seu espaço é pessoal e privado. Convites para colaboração compartilhada exigirão uma próxima etapa de permissões.':'Configure as credenciais em config.js e a lista de e-mails autorizados no Supabase.'}</p><button class="btn secondary" id="settings-logout" data-action="logout">Sair / trocar de conta</button></div>${digestPanel()}</div></div>`}
function renderCalendar(){const base=new Date();base.setDate(1);base.setMonth(base.getMonth()+monthOffset);let y=base.getFullYear(),m=base.getMonth(),first=new Date(y,m,1).getDay(),length=new Date(y,m+1,0).getDate();const names=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];let cells=Array.from({length:first},(_,i)=>({d:new Date(y,m,1-first+i),outside:true})).concat(Array.from({length},(_,i)=>({d:new Date(y,m,i+1),outside:false})));while(cells.length%7)cells.push({d:new Date(y,m,length+cells.length-first-length+1),outside:true});const evs=events(),ts=tasks().filter(t=>t.due&&t.status!=='Concluído');return `<div class="panel reveal"><div class="day-head panel-title"><h2>Agenda de produção</h2><div class="month-nav"><button class="icon-button" data-action="prev-month" aria-label="Mês anterior">‹</button><strong>${base.toLocaleDateString('pt-BR',{month:'long',year:'numeric'})}</strong><button class="icon-button" data-action="next-month" aria-label="Próximo mês">›</button></div></div><div class="calendar">${names.map(n=>`<div class="weekday">${n}</div>`).join('')}${cells.map(({d,outside})=>{let key=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`,ev=evs.filter(e=>e.date===key),td=ts.filter(t=>t.due===key);return `<div class="day ${outside?'outside':''} ${key===today()?'today':''}" data-day="${key}"><span class="day-number">${d.getDate()}</span>${[...ev.map(x=>`<div class="event-dot${['Gravação','Reunião','Cobertura'].includes(x.type)||/^(grava[cç][aã]o|reuni[aã]o|cobertura)\b/i.test(x.title||'')?'':' deadline'}" data-openevent="${esc(x.id)}" role="button" tabindex="0" title="Editar compromisso" style="cursor:pointer">${esc(x.title)}</div>`),...td.map(x=>`<div class="event-dot deadline" data-opentask="${esc(x.id)}" role="button" tabindex="0" title="Abrir tarefa (entrega)" style="cursor:pointer">${esc(x.title)}</div>`)].slice(0,3).join('')}${ev.length+td.length>3?`<div class="event-dot">+${ev.length+td.length-3}</div>`:''}</div>`}).join('')}</div><p class="form-note" style="margin-top:15px">Clique em um dia para agendar um compromisso. Os prazos das entregas aparecem automaticamente.</p></div>`}
function renderLiquid(){const c=$('#liquid-canvas');if(!c)return;const ctx=c.getContext('2d');if(!ctx)return;const parent=c.parentElement;let w,h;function resize(){w=c.width=Math.min(1000,Math.max(300,Math.round(parent.clientWidth*.65)));h=c.height=Math.max(180,Math.round(parent.clientHeight*.65))}resize();const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;let started=performance.now(),id;function frame(t){if(!c.isConnected){cancelAnimationFrame(id);return;}ctx.fillStyle='#0c0806';ctx.fillRect(0,0,w,h);ctx.globalCompositeOperation='screen';for(let i=0;i<4;i++){let x=w*(.18+i*.23)+Math.sin(t*.00025+i*2)*w*.13,y=h*(.3+(i%2)*.35)+Math.cos(t*.00022+i)*h*.22,r=Math.max(w,h)*(.29+i*.015);let g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,i===1?'rgba(255,157,90,.85)':'rgba(255,90,0,.7)');g.addColorStop(.5,'rgba(255,90,0,.26)');g.addColorStop(1,'rgba(255,90,0,0)');ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2)}ctx.globalCompositeOperation='source-over';if(!reduce)id=requestAnimationFrame(frame)}id=requestAnimationFrame(frame);}
function bindCardGlow(){$$('.data-card,.metric').forEach(card=>card.addEventListener('pointermove',e=>{const b=card.getBoundingClientRect();card.style.setProperty('--mx',`${e.clientX-b.left}px`);card.style.setProperty('--my',`${e.clientY-b.top}px`)}))}
function options(items,selected,includeNone=false){return (includeNone?'<option value="">Selecione...</option>':'')+items.map(x=>`<option value="${esc(x.id)}" ${selected===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}
function field(label,name,value='',type='text',extra=''){return `<div class="form-field"><label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}></div>`}
function selectField(label,name,opts,value='',extra=''){return `<div class="form-field"><label for="f-${name}">${esc(label)}</label><select id="f-${name}" name="${name}" ${extra}>${opts}</select></div>`}
function textArea(label,name,value=''){return `<div class="form-field wide"><label for="f-${name}">${esc(label)}</label><textarea name="${name}" id="f-${name}">${esc(value)}</textarea></div>`}
function formWrap(kind,title,fields,existing=false,canDelete=false){openModal(title,`<form id="entry-form" data-kind="${kind}" class="form-grid">${fields}<div class="form-field wide"><p class="form-note">${existing?'As alterações serão persistidas no espaço atual.':'O registro será salvo no espaço atual.'}</p></div><div class="form-actions form-field wide"><div>${canDelete?`<button type="button" class="btn danger" data-action="delete-${kind}">Excluir</button>`:''}</div><div style="display:flex;gap:9px"><button type="button" class="btn secondary" data-close="modal">Cancelar</button><button type="submit" class="btn">${existing?'Salvar alterações':'Criar registro'}</button></div></div></form>`)}
function openModal(title,html){$('#modal-title').textContent=title;$('#modal-content').innerHTML=html;$('#modal-layer').classList.remove('hidden');$('#modal-layer').setAttribute('aria-hidden','false');$('#modal-layer').querySelector('input,select,button')?.focus()}
function closeModal(){$('#modal-layer').classList.add('hidden');$('#modal-layer').setAttribute('aria-hidden','true');$('#modal-content').innerHTML='';$('.modal')?.classList.remove('modal-wide');editId=null;pendingLink=null}
let editId=null,calendarDate=null;
function companyForm(id=null){let x=db.companies.find(c=>c.id===id);editId=x?.id||null;formWrap('company',x?'Editar empresa':'Nova empresa',field('Nome da empresa','name',x?.name||'','text','required maxlength="90"')+field('Cor de identificação','color',x?.color||'#ff5a00','color')+`<div class="form-field wide"><label for="f-avatarFile">Imagem de perfil da empresa</label>${x?.avatar?`<img class="upload-preview" src="${esc(x.avatar)}" alt="Imagem atual">`:''}<input id="f-avatarFile" type="file" name="avatarFile" accept="image/png,image/jpeg,image/webp"><span class="help">Escolha JPG, PNG ou WebP (até 4 MB). A imagem será redimensionada para um ícone leve. Se não selecionar outra, a atual será mantida.</span>${x?.avatar?`<label><input type="checkbox" name="removeAvatar" value="yes" style="width:auto"> Remover imagem atual</label>`:''}</div>`+(x?selectField('Situação','archived','<option value="false">Ativa</option><option value="true">Arquivada</option>',String(!!x.archived)):'') ,!!x,!!x)}
function clientForm(id=null){let x=db.clients.find(c=>c.id===id);editId=x?.id||null;let comps=companyList();if(!comps.length){toast('Cadastre uma empresa primeiro.');companyForm();return}let comp= x?.companyId||(activeOrg!=='all'?activeOrg:comps[0].id);formWrap('client',x?'Editar cliente':'Novo cliente',field('Nome do cliente','name',x?.name||'','text','required maxlength="110"')+selectField('Empresa','companyId',options(comps,comp),comp,'required')+field('Contato / WhatsApp','contact',x?.contact||'')+field('Tipo de contrato','contract',x?.contract||'Mensal')+clientKindFields(x)+field('Serviços contratados','services',x?.services||'')+attachmentsField(x)+textArea('Observações','notes',x?.notes||''),!!x,!!x)}
function batchForm(id=null,preselectedClient=null){let x=db.batches.find(b=>b.id===id);editId=x?.id||null;let companies=companyList(),clients=db.clients;if(!companies.length){toast('Cadastre uma empresa primeiro.');return}if(!clients.length){toast('Cadastre um cliente antes de criar um lote.');clientForm();return}let companyId=x?.companyId||(activeOrg!=='all'?activeOrg:companies[0].id);let clientsVisible=clients.filter(c=>c.companyId===companyId);let clientId=x?.clientId||preselectedClient||clientsVisible[0]?.id||'';let fields=field('Nome do lote','title',x?.title||'','text','required maxlength="110"')+selectField('Empresa','companyId',options(companies,companyId),companyId,'required')+selectField('Cliente','clientId',options(clientsVisible,clientId,true),clientId,'required')+field('Período (ex.: Novembro 2026)','period',x?.period||'')+field('Meta de entregas','targetCount',x?.targetCount||'','number','min="0" max="500"')+field('Prazo final','due',x?.due||'','date')+selectField('Situação','status',['Em andamento','Pausado','Concluído'].map(s=>`<option value="${s}" ${s===(x?.status||'Em andamento')?'selected':''}>${s}</option>`).join(''),x?.status)+textArea('Descrição','description',x?.description||'')+attachmentsField(x);formWrap('batch',x?'Editar lote':'Novo lote',fields,!!x,!!x)}
function taskForm(id=null){let x=db.tasks.find(t=>t.id===id);editId=x?.id||null;const bs=batches();if(!bs.length){toast('Crie um lote antes de cadastrar entregas.');batchForm();return}let chosen=x?.batchId||openedBatch||bs[0].id,b=db.batches.find(b=>b.id===chosen);const types=['Vídeo','Arte estática','Carrossel','Roteiro','Motion','Story Maker','Outro'];formWrap('task',x?'Editar entrega':'Nova entrega',field('Título da entrega','title',x?.title||'','text','required maxlength="140"')+selectField('Lote','batchId',options(bs.map(b=>({id:b.id,name:b.title+' — '+clientName(b.clientId)})),chosen),chosen,'required')+selectField('Tipo','type',types.map(v=>`<option ${x?.type===v?'selected':''}>${v}</option>`).join(''),x?.type)+selectField('Status','status',statuses.map(s=>`<option ${s===(x?.status||'A fazer')?'selected':''}>${s}</option>`).join(''),x?.status)+selectField('Prioridade','priority',['Baixa','Normal','Alta'].map(s=>`<option ${s===(x?.priority||'Normal')?'selected':''}>${s}</option>`).join(''),x?.priority)+field('Prazo','due',x?.due||'','date')+attachmentsField(x)+checklistField(x)+textArea('Observações','notes',x?.notes||''),!!x,!!x)}
function eventForm(id=null,day=null){let x=db.events.find(e=>e.id===id);editId=x?.id||null;let companies=companyList(),companyId=x?.companyId||(activeOrg!=='all'?activeOrg:companies[0]?.id);if(!companies.length){toast('Cadastre uma empresa primeiro.');return}formWrap('event',x?'Editar compromisso':'Novo compromisso',field('Título','title',x?.title||'','text','required maxlength="130"')+selectField('Empresa','companyId',options(companies,companyId),companyId)+field('Data','date',x?.date||day||today(),'date','required')+field('Horário (opcional)','time',x?.time||'','time')+selectField('Tipo','type',['Gravação','Reunião','Entrega','Cobertura','Outro'].map(s=>`<option ${x?.type===s?'selected':''}>${s}</option>`).join(''),x?.type)+textArea('Observações','notes',x?.notes||''),!!x,!!x)}
function validateForm(fd,kind){const name=(fd.get('name')||fd.get('title')||'').trim();if(!name){toast('Informe um nome ou título.');return false}if(kind==='batch'){let c=db.clients.find(c=>c.id===fd.get('clientId'));if(!c||c.companyId!==fd.get('companyId')){toast('Selecione um cliente da empresa escolhida.');return false}}return true}
async function resizeLogo(file){if(!file)return null;if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Use imagem PNG, JPG ou WebP.');if(file.size>4*1024*1024)throw new Error('A imagem pode ter no máximo 4 MB.');const bmp=await createImageBitmap(file);try{const canvas=document.createElement('canvas');const max=240;const scale=Math.min(1,max/Math.max(bmp.width,bmp.height));canvas.width=Math.max(1,Math.round(bmp.width*scale));canvas.height=Math.max(1,Math.round(bmp.height*scale));const c=canvas.getContext('2d');c.drawImage(bmp,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/webp',.79)}finally{bmp.close();}}
async function saveForm(form){const kind=form.dataset.kind;let fd=new FormData(form);if(!validateForm(fd,kind))return;let entity={company:'companies',client:'clients',batch:'batches',task:'tasks',event:'events',opportunity:'opportunities'}[kind];let old=db[entity].find(x=>x.id===editId),record={...old,...Object.fromEntries(fd.entries())};record.id=editId||uid();record.created=old?.created||new Date().toISOString();
try{
 if(kind==='company'){record.archived=record.archived==='true';delete record.avatarFile;delete record.removeAvatar;const f=fd.get('avatarFile');if(fd.get('removeAvatar')==='yes')record.avatar='';if(f?.size)record.avatar=await resizeLogo(f);}
 if(kind==='opportunity'){record.value=Math.max(0,Number(fd.get('value')||0));record.status=OPPORTUNITY_STAGES.includes(record.status)?record.status:'Novo contato';record.updatedAt=new Date().toISOString();}
  if(kind==='client')clientRecordFix(record,old);if(kind==='batch'||kind==='task'||kind==='client'){record.attachments=parseAttachments(fd.get('attachmentsText'));delete record.attachmentsText;delete record.link;}
 if(kind==='task'){taskRecordFix(record,fd,old);}
 const wasEditing=!!old;if(old)Object.assign(old,record);else db[entity].push(record);afterSave(kind,record,wasEditing);if(kind==='company'&&record.archived&&activeOrg===record.id)activeOrg='all';save();closeModal();toast(wasEditing?'Registro atualizado.':'Registro criado.');render();
}catch(error){toast(error.message||'Falha ao salvar o formulário.');}}

function deleteEntity(kind){let entity={company:'companies',client:'clients',batch:'batches',task:'tasks',event:'events',opportunity:'opportunities'}[kind];let id=editId,x=db[entity].find(r=>r.id===id);if(!x)return;let blockers={company:db.clients.some(c=>c.companyId===id)||db.batches.some(b=>b.companyId===id),client:db.tasks.some(t=>t.clientId===id),batch:db.tasks.some(t=>t.batchId===id)};if(blockers[kind]){toast('Este registro possui vínculos. Remova-os antes de excluir.');return}if(!confirm(`Excluir "${x.name||x.title}"? Esta ação não pode ser desfeita.`))return;db[entity]=db[entity].filter(r=>r.id!==id);if(kind==='company'&&activeOrg===id)activeOrg='all';if(kind==='batch'&&openedBatch===id)openedBatch=null;save();closeModal();toast('Registro excluído.');render()}
function exportData(){const blob=new Blob([JSON.stringify({format:'oz-planner',version:1,data:db},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`ozzy-backup-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('Backup exportado.')}
function importData(file){if(!file)return;const reader=new FileReader();reader.onload=()=>{try{let obj=JSON.parse(reader.result),data=obj.data;if(!['oz-planner','oz-planner-preview'].includes(obj.format)||!data||!['companies','clients','batches','tasks','events'].every(k=>Array.isArray(data[k])))throw new Error('Formato inválido');if(!confirm('Substituir todos os dados atuais deste espaço pelo backup? Essa ação sobrescreverá registros existentes.'))return;db=data;activeOrg='all';save();render();toast('Backup importado.')}catch(e){toast('Arquivo JSON inválido para esta versão.')}};reader.readAsText(file)}
function doAction(action){if(action==='back-clients'){openedClient=null;render()}else if(action==='client-edit'){clientForm(openedClient)}else if(action==='client-newbatch'){const c=db.clients.find(x=>x.id===openedClient);if(c){activeOrg=c.companyId;batchForm(null,c.id)}}else if(action==='opportunity-new')opportunityForm();else if(action==='opportunity-edit')opportunityForm(editId);else if(action==='opportunity-convert')convertOpportunity(editId);else if(action==='company-new')companyForm();else if(action==='client-new')clientForm();else if(action==='batch-new')batchForm();else if(action==='task-new')taskForm2();else if(action==='event-new')eventForm(null,calendarDate);else if(action==='back-batches'){openedBatch=null;render()}else if(action==='batch-edit')batchForm(openedBatch);else if(action==='prev-month'){monthOffset--;render()}else if(action==='next-month'){monthOffset++;render()}else if(action==='logout')window.OZCloud?.signOut();else if(action==='export-data')exportData();else if(action==='import-data')$('#import-json')?.click();else if(action.startsWith('delete-'))deleteEntity(action.slice(7))}

/* ================================================================
   v4 — Leads do site (WhatsApp), Orçamentos (calculadora) e atalhos
   ================================================================ */
const LEAD_STATUSES=['Novo','Em conversa','Virou oportunidade','Descartado'];
const QUOTE_STATUSES=['Rascunho','Enviado','Aprovado','Recusado'];
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const digits=v=>String(v||'').replace(/\D/g,'');
const brandName=name=>/s[oō]zza/i.test(String(name||''))?'Sōzza Studio':String(name||'');
const WA_ICON='<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.9-4.45 9.9-9.91A9.88 9.88 0 0 0 12.04 2Zm5.8 14.07c-.24.68-1.42 1.3-1.95 1.34-.5.05-.97.23-3.27-.68-2.77-1.09-4.52-3.92-4.66-4.1-.13-.18-1.11-1.48-1.11-2.82s.7-2 .95-2.27a1 1 0 0 1 .72-.34h.52c.17 0 .39-.06.61.47.24.56.8 1.94.86 2.08.07.14.12.3.02.48-.09.18-.14.3-.27.46l-.41.48c-.14.14-.28.29-.12.56.16.28.71 1.17 1.53 1.9 1.05.94 1.94 1.23 2.22 1.37.28.14.44.12.6-.07.17-.19.7-.82.89-1.1.18-.28.37-.23.62-.14.25.09 1.6.75 1.87.89.28.14.46.21.53.32.07.12.07.66-.17 1.34Z"/></svg>';
function waNumber(v){let d=digits(v);if(d.length===10||d.length===11)d='55'+d;return d.length>=12&&d.length<=13?d:''}
function waLink(phone,text=''){const n=waNumber(phone);return n?`https://wa.me/${n}${text?'?text='+encodeURIComponent(text):''}`:''}
function waButton(phone,text='',label='WhatsApp'){const href=waLink(phone,text);return href?`<a class="wa-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer" data-stop>${WA_ICON}<span>${esc(label)}</span></a>`:''}
function firstName(name){const n=String(name||'').trim().split(/\s+/)[0]||'';return /^lead do site/i.test(name||'')?'':n}
const BUSINESS_WORDS=/^(cl[ií]nica|loja|[oó]tica|studio|est[uú]dio|escrit[oó]rio|restaurante|academia|sal[aã]o|dra?\.?|instituto|centro|grupo|empresa|lead)$/i;
function greeting(name){const n=firstName(name);const ok=n&&!BUSINESS_WORDS.test(n)&&String(name).trim().split(/\s+/).length<=4;return `Olá${ok?', '+n:''}! Tudo bem? Aqui é o Matheus.`}
function timeAgo(iso){const s=Math.max(0,(Date.now()-new Date(iso).getTime())/1000);if(s<60)return 'agora';if(s<3600)return `há ${Math.floor(s/60)} min`;if(s<86400)return `há ${Math.floor(s/3600)} h`;const d=Math.floor(s/86400);return d===1?'ontem':d<30?`há ${d} dias`:new Date(iso).toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})}
async function copyText(text,okMessage='Copiado!'){try{await navigator.clipboard.writeText(text);toast(okMessage)}catch{const t=document.createElement('textarea');t.value=text;document.body.appendChild(t);t.select();try{document.execCommand('copy');toast(okMessage)}catch{toast('Não foi possível copiar. Selecione o texto manualmente.')}t.remove()}}

/* ---------- Tabela de preços (Sōzza Studio, conforme o site) ---------- */
const SOZZA_CATALOG=[
 ['Pacotes captação + edição','Pacote Bronze','4 vídeos editados · captação de até 2h',690,'pacote'],
 ['Pacotes captação + edição','Pacote Prata','8 vídeos editados · captação de até 3h',1290,'pacote'],
 ['Pacotes captação + edição','Pacote Ouro','12 vídeos editados · captação de até 4h',1890,'pacote'],
 ['Story Maker','Story Live','Cobertura de até 2h · Stories em tempo real',300,'evento'],
 ['Story Maker','Story + Reels','Até 3h · Stories em tempo real + 1 Reels',490,'evento'],
 ['Story Maker','Story Experience','Até 5h · bastidores, Stories + Reels de encerramento',790,'evento'],
 ['Story Maker','Story Maker avulso','Por hora (mínimo 2h)',130,'hora',2],
 ['Story Maker','Reels resumo','Reels com os melhores momentos',250,'reels'],
 ['Story Maker','Hora adicional de cobertura','Além do tempo do pacote',150,'hora'],
 ['Story Maker','Fotos do evento','iPhone 14 Pro · até 60 fotos tratadas',150,'evento'],
 ['Captação (sem edição)','Captação 2 horas','Material bruto',300,'diária'],
 ['Captação (sem edição)','Captação 4 horas','Material bruto',500,'diária'],
 ['Captação (sem edição)','Captação 8 horas','Material bruto',850,'diária'],
 ['Captação (sem edição)','Hora extra de captação','',150,'hora'],
 ['Edição (material do cliente)','Edição Básica','Cortes, transições simples, cor padrão',100,'vídeo'],
 ['Edição (material do cliente)','Edição Intermediária','Lettering, sound design, color, efeitos',160,'vídeo'],
 ['Edição (material do cliente)','Edição Elaborada','Motion graphics, efeitos complexos, trilha mixada',250,'vídeo'],
 ['Design','Card estático','Feed, anúncios, vetores',55,'arte'],
 ['Design','Carrossel','Até 5 páginas',120,'carrossel'],
 ['Design','Página extra de carrossel','',20,'página'],
 ['Design','Motion','Animação de até 20s',80,'animação'],
 ['Design','Identidade visual','Logo, tipografia, paleta e manual (a partir de)',800,'projeto'],
 ['Painel de LED','Adaptação de arte para LED','Até 10s · 1 formato',210,'peça'],
 ['Painel de LED','Motion para LED','10s · criado do zero · 1 formato',320,'peça'],
 ['Painel de LED','Campanha LED','10s · 3 formatos',510,'campanha'],
 ['Painel de LED','Formato extra','',100,'formato'],
 ['Painel de LED','Troca de texto ou data','',60,'ajuste'],
 ['Painel de LED','Pacote mensal LED','4 motions por mês',1000,'mês']
].map(([cat,name,desc,price,unit,min],i)=>({id:'sz'+String(i+1).padStart(2,'0'),cat,name,desc,price,unit,min:min||0}));

function normalizeData(data){
 const d={...data};
 for(const k of ['companies','clients','batches','tasks','events','opportunities','quotes'])if(!Array.isArray(d[k]))d[k]=[];
 if(!d.catalogs||typeof d.catalogs!=='object')d.catalogs={};
 if(!d.settings||typeof d.settings!=='object')d.settings={};
 const sozza=d.companies.find(c=>/s[oō]zza/i.test(c.name||''));
 if(sozza&&!Array.isArray(d.catalogs[sozza.id]))d.catalogs[sozza.id]=structuredClone(SOZZA_CATALOG);
 return d;
}
function catalogFor(companyId){return Array.isArray(db.catalogs?.[companyId])?db.catalogs[companyId]:[]}

/* ---------- Leads (Supabase: tabela oz_leads) ---------- */
let leadsState={list:[],loaded:false,loading:false,error:'',filter:'Novo',lastFetch:0};
let pendingLink=null;
function leadsOnline(){return !!window.OZCloud?.client}
async function fetchLeads(force=false){
 if(!leadsOnline()){leadsState.loaded=true;return}
 if(leadsState.loading)return;
 if(!force&&leadsState.loaded&&Date.now()-leadsState.lastFetch<30000)return;
 leadsState.loading=true;
 try{const {data,error}=await window.OZCloud.client.from('oz_leads').select('*').order('created_at',{ascending:false}).limit(500);if(error)throw error;leadsState.list=data||[];leadsState.error=''}
 catch(err){leadsState.error=err?.message||'Falha ao carregar os leads.'}
 finally{leadsState.loading=false;leadsState.loaded=true;leadsState.lastFetch=Date.now();updateLeadBadge();if(page==='leads'||page==='dashboard')render()}
}
function updateLeadBadge(){const el=$('#lead-badge');if(!el)return;const n=leadsState.list.filter(l=>l.status==='Novo').length;el.textContent=n>99?'99+':String(n);el.classList.toggle('hidden',!n)}
async function patchLead(id,patch,quiet=false){
 if(!leadsOnline()){toast('Entre com Google para gerenciar os leads.');return false}
 const {error}=await window.OZCloud.client.from('oz_leads').update(patch).eq('id',id);
 if(error){toast('Não foi possível atualizar o lead.');return false}
 const l=leadsState.list.find(x=>x.id===id);if(l)Object.assign(l,patch);updateLeadBadge();if(!quiet){toast('Lead atualizado.');render()}return true
}
async function removeLead(id){
 const l=leadsState.list.find(x=>x.id===id);if(!l)return;
 if(!confirm(`Apagar o lead "${l.service}"? Esta ação não pode ser desfeita.`))return;
 const {error}=await window.OZCloud.client.from('oz_leads').delete().eq('id',id);
 if(error){toast('Não foi possível apagar o lead.');return}
 leadsState.list=leadsState.list.filter(x=>x.id!==id);updateLeadBadge();toast('Lead apagado.');render()
}
function sourceLabel(l){const s=String(l.source||'').toLowerCase();if(s.includes('insta'))return 'Instagram';if(s.includes('google'))return 'Google';if(s.includes('face'))return 'Facebook';if(s==='bio')return 'Link da bio';if(s==='direto'||!s)return 'Acesso direto';return l.source}
function renderLeads(){
 fetchLeads();
 if(!leadsOnline())return `<section class="panel reveal lead-intro"><div class="panel-title"><h2>Conecte sua conta para ver os leads</h2><span class="chip yellow">Modo demonstração</span></div><p class="batch-note">Os cliques do site ficam guardados no Supabase e só aparecem quando você entra com Google. No modo demonstração esta área fica vazia.</p></section>${leadHowItWorks()}`;
 if(!leadsState.loaded)return `<div class="panel reveal"><p class="batch-note">Carregando leads...</p></div>`;
 const all=leadsState.list,now=Date.now(),day=86400000;
 const todayCount=all.filter(l=>new Date(l.created_at).toDateString()===new Date().toDateString()).length;
 const week=all.filter(l=>now-new Date(l.created_at)<7*day).length;
 const waiting=all.filter(l=>l.status==='Novo').length;
 const month=all.filter(l=>now-new Date(l.created_at)<30*day);
 const converted=month.filter(l=>l.status==='Virou oportunidade').length;
 const rate=month.length?Math.round(converted/month.length*100):0;
 const tabs=[...LEAD_STATUSES,'Todos'];const f=leadsState.filter;
 const list=all.filter(l=>f==='Todos'||l.status===f);
 const counts={};month.forEach(l=>{const k=l.service.replace(/\s*\(.*$/,'').replace(/^Tenho interesse (no|na|em)\s*/i,'').replace(/\.$/,'').trim()||l.service;counts[k]=(counts[k]||0)+1});
 const top=Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,6);const max=top[0]?.[1]||1;
 return `${leadsState.error?`<div class="panel lead-error"><b>Não consegui carregar os leads.</b><p class="batch-note">${esc(leadsState.error)}</p></div>`:''}
 <div class="kpis reveal">${[['Cliques hoje',todayCount,'◉','No site da Sōzza Studio'],['Últimos 7 dias',week,'↗','Pedidos de contato'],['Aguardando você',waiting,'!','Status “Novo”'],['Conversão (30 dias)',rate+'%','✓',`${converted} viraram oportunidade`]].map(x=>`<div class="metric"><div class="metric-label">${x[0]}<span class="metric-icon">${x[2]}</span></div><div class="metric-value">${x[1]}</div><div class="metric-foot">${x[3]}</div></div>`).join('')}</div>
 <div class="grid-layout"><div>
  <div class="lead-tabs" role="tablist">${tabs.map(t=>{const n=t==='Todos'?all.length:all.filter(l=>l.status===t).length;return `<button type="button" role="tab" aria-selected="${f===t}" class="lead-tab ${f===t?'active':''}" data-action="lead-filter" data-filter="${esc(t)}">${esc(t)} <span>${n}</span></button>`}).join('')}</div>
  ${list.length?`<div class="lead-list">${list.map(leadCard).join('')}</div>`:empty('◉',f==='Novo'?'Nenhum lead novo':'Nada por aqui',f==='Novo'?'Quando alguém clicar em um botão de WhatsApp do seu site, o pedido aparece aqui na hora.':'Nenhum lead com este status.')}
 </div><div>
  <section class="panel reveal"><div class="panel-title"><h2>Mais procurados</h2><span class="chip">30 dias</span></div>${top.length?`<div class="rank-list">${top.map(([name,n])=>`<div class="rank-row"><div class="rank-label"><span>${esc(name)}</span><b>${n}</b></div><div class="progressbar"><span style="width:${Math.round(n/max*100)}%"></span></div></div>`).join('')}</div>`:'<p class="batch-note">O ranking aparece assim que chegarem os primeiros cliques.</p>'}</section>
  ${leadHowItWorks()}
 </div></div>`;
}
function leadCard(l){
 const sel=LEAD_STATUSES.map(s=>`<option ${s===l.status?'selected':''}>${esc(s)}</option>`).join('');
 return `<article class="lead-card ${l.status==='Novo'?'is-new':''}"><div class="lead-top"><span class="lead-code" title="Código que aparece no fim da mensagem do cliente">#${esc(l.ref_code)}</span><span class="lead-time">${esc(timeAgo(l.created_at))}</span><span class="lead-meta">${esc(sourceLabel(l))}${l.device?' · '+esc(l.device):''}${l.section?' · '+esc(l.section):''}</span></div>
 <h3>${esc(l.service)}</h3>${l.name||l.phone?`<p class="lead-person">${esc(l.name||'Sem nome')}${l.phone?' · '+esc(l.phone):''}</p>`:''}${l.notes?`<p class="batch-note">${esc(l.notes)}</p>`:''}
 <div class="lead-actions"><select class="field-control lead-status" data-lead-status="${esc(l.id)}" aria-label="Status do lead">${sel}</select>${waButton(l.phone,greeting(l.name),'Responder')}${l.status!=='Virou oportunidade'?`<button type="button" class="btn secondary sm" data-action="lead-convert" data-id="${esc(l.id)}">Virar oportunidade →</button>`:''}<button type="button" class="btn ghost sm" data-action="lead-edit" data-id="${esc(l.id)}">Editar</button><button type="button" class="icon-button sm" data-action="lead-delete" data-id="${esc(l.id)}" title="Apagar lead" aria-label="Apagar lead">×</button></div></article>`;
}
function leadHowItWorks(){return `<section class="panel reveal"><div class="panel-title"><h2>Como funciona</h2></div><ol class="how-list"><li>O cliente clica em um botão de WhatsApp no seu site.</li><li>O Ozzy registra o serviço que ele escolheu e de onde veio (Instagram, Google…).</li><li>A mensagem chega no seu WhatsApp com um código, ex.: <b>#K7Q2</b>. Procure o mesmo código aqui.</li><li>Preencha nome e telefone e use “Virar oportunidade” para seguir no Comercial.</li></ol><button type="button" class="btn secondary" data-action="wa-biolink">Link para a bio do Instagram</button></section>`}
function leadForm(id){
 const l=leadsState.list.find(x=>x.id===id);if(!l)return;
 openModal('Editar lead',`<form id="lead-form" data-id="${esc(l.id)}" class="form-grid"><div class="form-field wide"><p class="form-note">Pedido: <b>${esc(l.service)}</b> · código #${esc(l.ref_code)} · ${esc(new Date(l.created_at).toLocaleString('pt-BR'))}</p></div>${field('Nome do cliente','name',l.name||'','text','maxlength="110"')}${field('WhatsApp (com DDD)','phone',l.phone||'','tel','maxlength="40" placeholder="(81) 99999-9999"')}${selectField('Status','status',LEAD_STATUSES.map(s=>`<option ${s===l.status?'selected':''}>${esc(s)}</option>`).join(''))}${textArea('Observações','notes',l.notes||'')}<div class="form-actions form-field wide"><div></div><div style="display:flex;gap:9px"><button type="button" class="btn secondary" data-close="modal">Cancelar</button><button type="submit" class="btn">Salvar lead</button></div></div></form>`);
}
function convertLead(id){
 const l=leadsState.list.find(x=>x.id===id);if(!l)return;
 opportunityForm(null,'Novo contato');
 const set=(n,v)=>{const el=$(`#entry-form [name="${n}"]`);if(el&&v)el.value=v};
 set('name',l.name||`Lead do site #${l.ref_code}`);set('contact',l.phone);set('service',l.service.replace(/^Tenho interesse (no|na|em)\s*/i,''));
 set('notes',`Veio do site (${sourceLabel(l)}${l.section?', seção '+l.section:''}) em ${new Date(l.created_at).toLocaleString('pt-BR')}. Código #${l.ref_code}.${l.notes?'\n'+l.notes:''}`);
 const sozza=companyList().find(c=>/s[oō]zza/i.test(c.name));if(sozza)set('companyId',sozza.id);
 pendingLink={type:'lead',id:l.id,code:l.ref_code};
}
function bioLinkModal(){
 const base=location.origin+location.pathname.replace(/[^/]*$/,'');
 const bio=base+'w.html?s=bio';
 openModal('Link de WhatsApp para a bio',`<div class="form-grid"><div class="form-field wide"><p class="batch-note">Use este link na bio do Instagram (ou em qualquer lugar). Ele registra o lead aqui e abre o seu WhatsApp com a mensagem pronta.</p></div><div class="form-field wide"><label for="bio-link">Link para a bio</label><div class="copy-row"><input id="bio-link" readonly value="${esc(bio)}"><button type="button" class="btn" data-action="copy" data-copy="${esc(bio)}">Copiar</button></div></div><div class="form-field wide"><label>Outros pontos de contato</label><div class="copy-list">${[['Destaque “Orçamento” dos Stories','stories'],['Assinatura de e-mail','email'],['Cartão de visita / QR code','cartao']].map(([label,s])=>{const u=base+'w.html?s='+s;return `<div class="copy-row"><span>${esc(label)}</span><button type="button" class="btn secondary sm" data-action="copy" data-copy="${esc(u)}">Copiar link</button></div>`}).join('')}</div><span class="help">Cada link mostra a origem certa na lista de leads.</span></div></div>`);
}

/* ---------- Orçamentos / calculadora de pacotes personalizados ---------- */
let quoteDraft=null;
function newDraft(companyId){const sozza=companyList().find(c=>/s[oō]zza/i.test(c.name));const cid=companyId||(activeOrg!=='all'?activeOrg:(sozza||companyList()[0])?.id);return {id:null,companyId:cid,client:'',contact:'',items:{},travel:0,discountType:'pct',discount:0,rush:0,validDays:7,notes:'',status:'Rascunho'}}
function draft(){if(!quoteDraft||!companyList().some(c=>c.id===quoteDraft.companyId))quoteDraft=newDraft();return quoteDraft}
function quoteLines(q){const cat=catalogFor(q.companyId);return Object.entries(q.items||{}).map(([id,qty])=>{const it=cat.find(x=>x.id===id)||(q.snapshot||[]).find(x=>x.id===id);return it&&qty>0?{...it,qty,total:it.price*qty}:null}).filter(Boolean)}
function quoteTotals(q){const lines=quoteLines(q);const subtotal=lines.reduce((s,l)=>s+l.total,0);const rush=Math.round(subtotal*(Number(q.rush)||0))/100;const discount=q.discountType==='pct'?Math.round((subtotal+rush)*Math.min(100,Number(q.discount)||0))/100:Math.min(subtotal+rush,Number(q.discount)||0);const travel=Math.max(0,Number(q.travel)||0);return {lines,subtotal,rush,discount,travel,total:Math.max(0,subtotal+rush-discount+travel)}}
function quoteText(q){
 const t=quoteTotals(q);const company=brandName(orgName(q.companyId));
 const rows=t.lines.map(l=>`• ${l.name}${l.qty>1?` × ${l.qty}`:''}${l.desc?` (${l.desc})`:''} — ${money(l.total)}`);
 return [`*Orçamento ${company}*`,q.client?`Cliente: ${q.client}`:'','',...rows,'',t.rush?`Taxa de urgência (${q.rush}%): ${money(t.rush)}`:'',t.travel?`Deslocamento: ${money(t.travel)}`:'',t.discount?`Desconto${q.discountType==='pct'?` (${q.discount}%)`:''}: − ${money(t.discount)}`:'',`*Total: ${money(t.total)}*`,'',`Válido por ${q.validDays||7} dias.`,q.notes?q.notes:''].filter((x,i,a)=>x!==''||(a[i-1]!==''&&i>0)).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
function renderQuotes(){
 const q=draft();const comps=companyList();const cat=catalogFor(q.companyId);
 const groups=[...new Set(cat.map(i=>i.cat||'Outros'))];
 const names=[...new Set([...db.clients.map(c=>c.name),...(db.opportunities||[]).map(o=>o.name)])].filter(Boolean);
 const saved=(db.quotes||[]).filter(x=>inOrg(x)).sort((a,b)=>(b.updatedAt||b.created||'').localeCompare(a.updatedAt||a.created||''));
 return `<div class="quote-toolbar reveal"><div class="form-field"><label for="q-company">Empresa</label><select id="q-company" class="field-control" data-quote-field="companyId">${options(comps,q.companyId)}</select></div><div class="form-field"><label for="q-client">Cliente</label><input id="q-client" class="field-control" list="q-clients" data-quote-field="client" value="${esc(q.client)}" placeholder="Nome do cliente" maxlength="110"><datalist id="q-clients">${names.map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div><div class="form-field"><label for="q-contact">WhatsApp</label><input id="q-contact" class="field-control" type="tel" data-quote-field="contact" value="${esc(q.contact)}" placeholder="(81) 99999-9999" maxlength="40"></div></div>
 ${aiPanel()}<div class="quote-layout"><div class="quote-catalog">${cat.length?groups.map(g=>`<section class="panel quote-group reveal"><div class="panel-title"><h2>${esc(g)}</h2></div><div class="quote-items">${cat.filter(i=>(i.cat||'Outros')===g).map(i=>{const qty=q.items[i.id]||0;return `<div class="quote-item ${qty?'selected':''}"><div class="quote-item-text"><b>${esc(i.name)}</b>${i.desc?`<small>${esc(i.desc)}</small>`:''}</div><span class="quote-price">${money(i.price)}<small>/${esc(i.unit||'un')}</small></span><div class="stepper" role="group" aria-label="Quantidade de ${esc(i.name)}"><button type="button" data-action="qty" data-item="${esc(i.id)}" data-delta="-1" aria-label="Diminuir" ${qty?'':'disabled'}>−</button><input type="number" min="0" max="999" inputmode="numeric" value="${qty}" data-qty-item="${esc(i.id)}" aria-label="Quantidade"><button type="button" data-action="qty" data-item="${esc(i.id)}" data-delta="1" aria-label="Aumentar">+</button></div></div>`}).join('')}</div></section>`).join(''):empty('＄','Sem tabela de preços','Cadastre os serviços desta empresa para montar orçamentos em segundos.','Criar tabela de preços','catalog-edit')}</div>
 <button type="button" class="quote-float" data-action="quote-scroll" id="quote-float">${quoteFloatHtml(q)}</button><aside class="quote-summary panel" id="quote-summary"><p class="eyebrow">${q.id?'EDITANDO ORÇAMENTO':'NOVO ORÇAMENTO'}</p><div id="quote-lines">${quoteSummaryHtml(q)}</div>
 <div class="quote-adjust"><div class="form-field"><label for="q-travel">Deslocamento (R$)</label><input id="q-travel" class="field-control" type="number" min="0" step="10" data-quote-field="travel" value="${esc(q.travel||'')}" placeholder="0"></div><div class="form-field"><label for="q-rush">Urgência (+%)</label><input id="q-rush" class="field-control" type="number" min="0" max="200" step="5" data-quote-field="rush" value="${esc(q.rush||'')}" placeholder="0"></div><div class="form-field"><label for="q-discount">Desconto</label><div class="discount-row"><input id="q-discount" class="field-control" type="number" min="0" step="1" data-quote-field="discount" value="${esc(q.discount||'')}" placeholder="0"><select class="field-control" data-quote-field="discountType" aria-label="Tipo de desconto"><option value="pct" ${q.discountType==='pct'?'selected':''}>%</option><option value="brl" ${q.discountType==='brl'?'selected':''}>R$</option></select></div></div><div class="form-field"><label for="q-valid">Validade (dias)</label><input id="q-valid" class="field-control" type="number" min="1" max="90" data-quote-field="validDays" value="${esc(q.validDays||7)}"></div><div class="form-field wide"><label for="q-notes">Observações no orçamento</label><textarea id="q-notes" class="field-control" rows="2" data-quote-field="notes" placeholder="Ex.: 50% na reserva da data, restante na entrega." maxlength="600">${esc(q.notes)}</textarea></div></div>
 <div id="quote-total">${quoteTotalHtml(q)}</div>
 <div class="quote-buttons"><button type="button" class="btn" data-action="quote-copy">Copiar para o WhatsApp</button>${waLink(q.contact)?`<button type="button" class="btn wa" data-action="quote-send">${WA_ICON} Enviar no WhatsApp</button>`:''}<button type="button" class="btn secondary" data-action="quote-save">${q.id?'Salvar alterações':'Salvar orçamento'}</button><button type="button" class="btn secondary" data-action="quote-opportunity">Criar oportunidade</button><button type="button" class="btn ghost" data-action="quote-clear">Limpar</button></div></aside></div>
 <section class="panel reveal" style="margin-top:22px"><div class="panel-title"><h2>Orçamentos salvos</h2><span class="chip">${saved.length}</span></div>${saved.length?`<div class="table-wrap"><table><thead><tr><th>Cliente</th><th>Itens</th><th>Total</th><th>Data</th><th>Status</th><th></th></tr></thead><tbody>${saved.map(s=>{const t=quoteTotals(s);return `<tr><td><b>${esc(s.client||'Sem nome')}</b><br><small style="color:var(--muted)">${esc(brandName(orgName(s.companyId)))}</small></td><td><small>${esc(t.lines.map(l=>(l.qty>1?l.qty+'× ':'')+l.name).join(', ')||'—')}</small></td><td><b>${money(t.total)}</b></td><td>${shortDate((s.updatedAt||s.created||'').slice(0,10))}</td><td><select class="field-control sm" data-quote-status="${esc(s.id)}" aria-label="Status do orçamento">${QUOTE_STATUSES.map(x=>`<option ${x===s.status?'selected':''}>${x}</option>`).join('')}</select></td><td class="row-buttons"><button type="button" class="btn secondary sm" data-action="quote-open" data-id="${esc(s.id)}">Abrir</button><button type="button" class="icon-button sm" data-action="quote-delete" data-id="${esc(s.id)}" aria-label="Apagar orçamento" title="Apagar">×</button></td></tr>`}).join('')}</tbody></table></div>`:'<p class="batch-note">Os orçamentos que você salvar ficam aqui, com status e total.</p>'}</section>`;
}
function quoteSummaryHtml(q){const t=quoteTotals(q);return t.lines.length?`<ul class="quote-lines">${t.lines.map(l=>`<li><span>${esc(l.name)}${l.qty>1?` <em>× ${l.qty}</em>`:''}</span><b>${money(l.total)}</b></li>`).join('')}</ul>`:'<p class="quote-empty">Escolha os serviços ao lado. O valor é calculado na hora.</p>'}
function quoteTotalHtml(q){const t=quoteTotals(q);return `<div class="quote-totals">${t.lines.length?`<div><span>Subtotal</span><b>${money(t.subtotal)}</b></div>`:''}${t.rush?`<div><span>Urgência</span><b>+ ${money(t.rush)}</b></div>`:''}${t.travel?`<div><span>Deslocamento</span><b>+ ${money(t.travel)}</b></div>`:''}${t.discount?`<div class="discount"><span>Desconto</span><b>− ${money(t.discount)}</b></div>`:''}<div class="grand"><span>Total</span><strong>${money(t.total)}</strong></div></div>`}
function quoteFloatHtml(q){const t=quoteTotals(q);const n=t.lines.reduce((s,l)=>s+l.qty,0);return `<span>${n?n+' item(ns)':'Nenhum item'}</span><strong>${money(t.total)}</strong><small>Ver resumo ↓</small>`}
function refreshQuoteSummary(){const q=draft();const a=$('#quote-lines'),b=$('#quote-total'),c=$('#quote-float');if(a)a.innerHTML=quoteSummaryHtml(q);if(b)b.innerHTML=quoteTotalHtml(q);if(c)c.innerHTML=quoteFloatHtml(q)}
function setQty(id,qty){const q=draft();const it=catalogFor(q.companyId).find(i=>i.id===id);if(!it)return;let n=Math.max(0,Math.min(999,Math.round(Number(qty)||0)));if(n&&it.min&&n<it.min)n=it.min;if(n)q.items[id]=n;else delete q.items[id];const row=document.querySelector(`[data-qty-item="${CSS.escape(id)}"]`);if(row){row.value=n;const wrap=row.closest('.quote-item');wrap?.classList.toggle('selected',!!n);const minus=wrap?.querySelector('[data-delta="-1"]');if(minus)minus.disabled=!n}refreshQuoteSummary()}
function saveQuote(silent=false){const q=draft();const t=quoteTotals(q);if(!t.lines.length){toast('Adicione pelo menos um serviço.');return null}const now=new Date().toISOString();const snapshot=t.lines.map(({qty,total,...it})=>it);let rec=q.id&&(db.quotes||[]).find(x=>x.id===q.id);const data={companyId:q.companyId,client:q.client.trim(),contact:q.contact.trim(),items:{...q.items},travel:Number(q.travel)||0,discountType:q.discountType,discount:Number(q.discount)||0,rush:Number(q.rush)||0,validDays:Number(q.validDays)||7,notes:q.notes,status:rec?.status||'Rascunho',total:t.total,snapshot,updatedAt:now};if(rec)Object.assign(rec,data);else{rec={id:uid(),created:now,...data};db.quotes.push(rec)}q.id=rec.id;save();if(!silent){toast('Orçamento salvo.');render()}return rec}
function loadQuote(id){const s=(db.quotes||[]).find(x=>x.id===id);if(!s)return;quoteDraft={id:s.id,companyId:s.companyId,client:s.client||'',contact:s.contact||'',items:{...s.items},travel:s.travel||0,discountType:s.discountType||'pct',discount:s.discount||0,rush:s.rush||0,validDays:s.validDays||7,notes:s.notes||'',status:s.status};render();window.scrollTo({top:0,behavior:'smooth'})}
function quoteToOpportunity(){const rec=saveQuote(true);if(!rec)return;const t=quoteTotals(rec);opportunityForm(null,'Proposta enviada');const set=(n,v)=>{const el=$(`#entry-form [name="${n}"]`);if(el&&v!==undefined&&v!=='')el.value=v};set('name',rec.client);set('companyId',rec.companyId);set('contact',rec.contact);set('service',t.lines.map(l=>(l.qty>1?l.qty+'× ':'')+l.name).join(' + ').slice(0,160));set('value',t.total.toFixed(2));set('notes',quoteText(rec));pendingLink={type:'quote',id:rec.id}}
function catalogEditor(){
 const q=draft();const rows=catalogFor(q.companyId);
 const row=(i={})=>`<div class="catalog-row"><input name="cat" class="field-control" value="${esc(i.cat||'')}" placeholder="Categoria" maxlength="60" aria-label="Categoria"><input name="name" class="field-control" value="${esc(i.name||'')}" placeholder="Serviço" maxlength="80" aria-label="Serviço" required><input name="desc" class="field-control" value="${esc(i.desc||'')}" placeholder="Detalhes (opcional)" maxlength="120" aria-label="Detalhes"><input name="price" class="field-control" type="number" min="0" step="0.01" value="${esc(i.price??'')}" placeholder="R$" aria-label="Preço" required><input name="unit" class="field-control" value="${esc(i.unit||'')}" placeholder="por (vídeo, hora…)" maxlength="20" aria-label="Unidade"><input name="min" class="field-control" type="number" min="0" value="${esc(i.min||'')}" placeholder="mín." aria-label="Quantidade mínima"><input type="hidden" name="itemId" value="${esc(i.id||'')}"><button type="button" class="icon-button sm" data-action="catalog-row-remove" aria-label="Remover linha">×</button></div>`;
 openModal(`Tabela de preços · ${brandName(orgName(q.companyId))}`,`<form id="catalog-form" class="catalog-form"><p class="form-note">Altere valores, adicione ou remova serviços. Orçamentos já salvos mantêm os valores da época.</p><div class="catalog-head"><span>Categoria</span><span>Serviço</span><span>Detalhes</span><span>Preço</span><span>Unidade</span><span>Mín.</span><span></span></div><div id="catalog-rows">${rows.map(row).join('')}</div><template id="catalog-row-tpl">${row()}</template><div class="form-actions"><div><button type="button" class="btn secondary" data-action="catalog-row-add">＋ Adicionar serviço</button>${/s[oō]zza/i.test(orgName(q.companyId))?'<button type="button" class="btn ghost" data-action="catalog-reset">Restaurar valores do site</button>':''}</div><div style="display:flex;gap:9px"><button type="button" class="btn secondary" data-close="modal">Cancelar</button><button type="submit" class="btn">Salvar tabela</button></div></div></form>`);
 $('.modal')?.classList.add('modal-wide');
}
function saveCatalog(form){const q=draft();const out=[];form.querySelectorAll('.catalog-row').forEach(r=>{const g=n=>r.querySelector(`[name="${n}"]`).value.trim();const name=g('name');if(!name)return;out.push({id:g('itemId')||uid(),cat:g('cat')||'Outros',name:name.slice(0,80),desc:g('desc').slice(0,120),price:Math.max(0,Number(g('price'))||0),unit:g('unit').slice(0,20)||'un',min:Math.max(0,Math.round(Number(g('min'))||0))})});db.catalogs[q.companyId]=out;Object.keys(q.items).forEach(id=>{if(!out.some(i=>i.id===id))delete q.items[id]});save();closeModal();toast('Tabela de preços salva.');render()}

/* ---------- Painel inicial: faixa comercial ---------- */
function commercialStrip(){
 fetchLeads();
 const ops=opportunities();const open=ops.filter(o=>['Proposta enviada','Negociação'].includes(o.status));const openValue=open.reduce((s,o)=>s+(Number(o.value)||0),0);
 const month=today().slice(0,7);const qs=(db.quotes||[]).filter(x=>inOrg(x)&&String(x.created||'').slice(0,7)===month);
 const newLeads=leadsState.list.filter(l=>l.status==='Novo').length;
 const items=[['leads','Leads novos do site',leadsOnline()?String(newLeads):'—',newLeads?'Responder agora →':'Nenhum aguardando'],['commercial','Em negociação',money(openValue),`${open.length} oportunidade(s)`],['quotes','Orçamentos no mês',String(qs.length),qs.length?money(qs.reduce((s,x)=>s+(Number(x.total)||0),0))+' orçados':'Monte um pacote →']];
 return `<div class="commercial-strip reveal">${items.map(([p,label,value,foot])=>`<button type="button" class="strip-item" data-navpage="${p}"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(foot)}</small></button>`).join('')}</div>`;
}

/* ---------- Ações e eventos do módulo ---------- */
function afterSave(kind,record){
 if(kind==='opportunity'&&record.status==='Fechado'){const o=db.opportunities.find(x=>x.id===record.id);const nc=clientFromOpportunity(db,o||record,true);if(nc)setTimeout(()=>toast(`Fechado! ${record.name} já está em Clientes (${clientKindOf(nc)}).`),400)}
 if(kind!=='opportunity'||!pendingLink)return;
 const link=pendingLink;pendingLink=null;
 if(link.type==='lead'){record.leadCode=link.code;patchLead(link.id,{status:'Virou oportunidade',opportunity_id:record.id,name:record.name.startsWith('Lead do site')?null:record.name.slice(0,110),phone:(record.contact||'').slice(0,40)||null},true).then(()=>{if(page==='leads'||page==='dashboard')render()})}
 if(link.type==='quote'){record.quoteId=link.id;const qt=(db.quotes||[]).find(x=>x.id===link.id);if(qt&&qt.status==='Rascunho')qt.status='Enviado'}
}
function extraAction(action,target){
 const id=target.dataset.id;
 switch(action){
  case 'lead-filter':leadsState.filter=target.dataset.filter;render();return true;
  case 'lead-refresh':fetchLeads(true);toast('Atualizando leads...');return true;
  case 'lead-edit':leadForm(id);return true;
  case 'lead-delete':removeLead(id);return true;
  case 'lead-convert':convertLead(id);return true;
  case 'wa-biolink':bioLinkModal();return true;
  case 'copy':copyText(target.dataset.copy,'Link copiado!');return true;
  case 'qty':{const q=draft();setQty(target.dataset.item,(q.items[target.dataset.item]||0)+Number(target.dataset.delta));return true}
  case 'quote-copy':{const q=draft();if(!quoteTotals(q).lines.length){toast('Adicione pelo menos um serviço.');return true}copyText(quoteText(q),'Orçamento copiado. É só colar no WhatsApp.');return true}
  case 'quote-send':{const q=draft();if(!quoteTotals(q).lines.length){toast('Adicione pelo menos um serviço.');return true}const rec=saveQuote(true);if(rec&&rec.status==='Rascunho'){rec.status='Enviado';save()}window.open(waLink(q.contact,quoteText(q)),'_blank','noopener');render();return true}
  case 'quote-save':saveQuote();return true;
  case 'quote-scroll':$('#quote-summary')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});return true;
  case 'quote-opportunity':quoteToOpportunity();return true;
  case 'quote-clear':if(Object.keys(draft().items).length&&!confirm('Limpar o orçamento atual?'))return true;quoteDraft=newDraft(draft().companyId);render();return true;
  case 'quote-open':loadQuote(id);return true;
  case 'quote-delete':{const s=(db.quotes||[]).find(x=>x.id===id);if(s&&confirm(`Apagar o orçamento de "${s.client||'Sem nome'}"?`)){db.quotes=db.quotes.filter(x=>x.id!==id);if(quoteDraft?.id===id)quoteDraft=newDraft(s.companyId);save();render();toast('Orçamento apagado.')}return true}
  case 'catalog-edit':catalogEditor();return true;
  case 'ai-quote':runAiQuote();return true;
  case 'ai-clear':aiState={...aiState,result:null,error:''};render();return true;
  case 'ai-alt':{const a=aiState.result?.alternatives?.[Number(target.dataset.index)];if(a){draft().items=Object.fromEntries(a.items.map(l=>[l.id,l.qty]));render();toast('Opção "'+a.label+'" aplicada.')}return true}
  case 'catalog-row-add':{const tpl=$('#catalog-row-tpl');const rows=$('#catalog-rows');if(tpl&&rows){rows.append(tpl.content.cloneNode(true));rows.lastElementChild?.querySelector('input')?.focus()}return true}
  case 'catalog-row-remove':target.closest('.catalog-row')?.remove();return true;
  case 'catalog-reset':if(confirm('Substituir a tabela pelos valores do site da Sōzza Studio?')){db.catalogs[draft().companyId]=structuredClone(SOZZA_CATALOG);save();closeModal();render();toast('Valores do site restaurados.')}return true;
 }
 return false;
}
document.addEventListener('input',e=>{
 const f=e.target.dataset?.quoteField;
 if(f&&f!=='companyId'&&f!=='discountType'){const q=draft();q[f]=e.target.value;if(f==='contact'){/* mostra/oculta botão enviar sem perder foco */const has=!!waLink(q.contact);const btn=$('[data-action="quote-send"]');if(has!==!!btn){const box=$('.quote-buttons');if(box&&has)box.children[0].insertAdjacentHTML('afterend',`<button type="button" class="btn wa" data-action="quote-send">${WA_ICON} Enviar no WhatsApp</button>`);if(btn&&!has)btn.remove()}}refreshQuoteSummary();return}
 if(e.target.dataset?.qtyItem){setQty(e.target.dataset.qtyItem,e.target.value)}
});
document.addEventListener('change',e=>{
 const f=e.target.dataset?.quoteField;
 if(f==='companyId'){quoteDraft={...newDraft(e.target.value),client:draft().client,contact:draft().contact};render();return}
 if(f==='discountType'){draft().discountType=e.target.value;refreshQuoteSummary();return}
 if(e.target.dataset?.quoteStatus){const s=(db.quotes||[]).find(x=>x.id===e.target.dataset.quoteStatus);if(s&&QUOTE_STATUSES.includes(e.target.value)){s.status=e.target.value;s.updatedAt=new Date().toISOString();save();toast('Status do orçamento: '+s.status)}return}
 if(e.target.dataset?.leadStatus){patchLead(e.target.dataset.leadStatus,{status:e.target.value})}
});
document.addEventListener('submit',e=>{
 if(e.target.matches('form#lead-form')){e.preventDefault();const fd=new FormData(e.target);const patch={name:String(fd.get('name')||'').trim().slice(0,110)||null,phone:String(fd.get('phone')||'').trim().slice(0,40)||null,notes:String(fd.get('notes')||'').trim().slice(0,2000)||null,status:LEAD_STATUSES.includes(fd.get('status'))?fd.get('status'):'Novo'};patchLead(e.target.dataset.id,patch).then(ok=>{if(ok)closeModal()})}
 if(e.target.matches('form#catalog-form')){e.preventDefault();saveCatalog(e.target)}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&leadsOnline())fetchLeads()});
setInterval(()=>{if(!document.hidden&&leadsOnline())fetchLeads(true)},120000);

/* ---------- Avisos por e-mail (configurações lidas pelo Google Apps Script) ---------- */
const DEFAULT_NICHES=['Eventos','Estética','Advocacia','Ótica','Moda','Seguros','Topografia','Marketing digital'];
function digestSettings(){const d=db.settings.digest||{};return {tasks:d.tasks!==false,events:d.events!==false,commercial:d.commercial!==false,trends:d.trends!==false,niches:Array.isArray(d.niches)&&d.niches.length?d.niches:DEFAULT_NICHES,email:d.email||''}}
function digestPanel(){const d=digestSettings();const box=(k,label,desc)=>`<label><input type="checkbox" data-digest="${k}" ${d[k]?'checked':''}><span><b>${label}</b><br><small style="color:var(--muted)">${desc}</small></span></label>`;
 return `<section class="panel reveal"><div class="panel-title"><h2>Avisos por e-mail</h2><span class="chip orange">Todo dia às 7h</span></div><p class="batch-note">Um resumo diário chega no seu Gmail. O envio é feito por um script na sua própria conta Google, que lê estas preferências.</p><div class="digest-grid">${box('tasks','Tarefas','Atrasadas, de hoje e dos próximos 3 dias')}${box('events','Lembretes','Compromissos e gravações de hoje e amanhã')}${box('commercial','Comercial','Leads novos do site e retornos marcados')}${box('trends','Em alta nos seus nichos','Google Trends Brasil + notícias do dia por nicho')}</div><div class="form-field wide" style="margin-top:14px"><label for="digest-niches">Nichos acompanhados (separados por vírgula)</label><input id="digest-niches" class="field-control niche-input" data-digest-niches value="${esc(d.niches.join(', '))}" maxlength="400"></div><div class="form-field wide" style="margin-top:12px"><label for="digest-email">Enviar para (vazio = seu Gmail de login)</label><input id="digest-email" class="field-control niche-input" type="email" data-digest-email value="${esc(d.email)}" placeholder="${esc(cloudUser?.email||'seu@gmail.com')}" maxlength="120"></div></section>`}
document.addEventListener('change',e=>{
 const t=e.target;
 if(t.dataset?.digest){db.settings.digest={...digestSettings(),[t.dataset.digest]:t.checked};save();toast('Preferência de e-mail salva.');return}
 if(t.matches?.('[data-digest-niches]')){const list=t.value.split(',').map(x=>x.trim()).filter(Boolean).slice(0,15).map(x=>x.slice(0,40));db.settings.digest={...digestSettings(),niches:list.length?list:DEFAULT_NICHES};save();toast('Nichos salvos.');return}
 if(t.matches?.('[data-digest-email]')){const v=t.value.trim();if(v&&!t.checkValidity()){toast('E-mail inválido.');return}db.settings.digest={...digestSettings(),email:v};save();toast('E-mail de destino salvo.')}
});

/* ---------- Orçamento com IA (Claude, via Supabase Edge Function oz-ai-quote) ---------- */
let aiState={text:'',loading:false,result:null,error:''};
/* IA desligada (01/12): sem créditos de API; orçamentos e pesquisas são feitos no Claude Code (/orcamento). Para religar: OZ_AI=true */
const OZ_AI=false;
function aiPanel(){
 if(!OZ_AI)return '';
 const r=aiState.result;const cat=catalogFor(draft().companyId);const nameOf=id=>cat.find(i=>i.id===id)?.name||id;
 const lines=items=>items.map(l=>`${l.qty>1?l.qty+'× ':''}${esc(nameOf(l.id))}`).join(' + ');
 return `<section class="panel ai-panel reveal"><div class="panel-title"><h2>✦ Orçamento com IA</h2><span class="chip orange">Claude</span></div>
 <p class="batch-note">Descreva a situação do cliente do seu jeito: tipo de evento ou projeto, duração, local, data, o que ele quer postar e quanto pode gastar. A IA monta o pacote com a sua tabela de preços.</p>
 <textarea id="ai-text" class="field-control ai-text" rows="4" maxlength="4000" data-ai-text placeholder="Ex.: Aniversário de 15 anos sábado que vem em Olinda, umas 5 horas de festa. A mãe quer stories ao vivo e um reels no final, e falou que o orçamento está apertado.">${esc(aiState.text)}</textarea>
 <div class="ai-actions"><button type="button" class="btn" data-action="ai-quote" ${aiState.loading?'disabled':''}>${aiState.loading?'Calculando…':'✦ Calcular com IA'}</button>${r?'<button type="button" class="btn ghost sm" data-action="ai-clear">Limpar sugestão</button>':''}<small class="help">${leadsOnline()?'Leva de 10 a 30 segundos.':'Disponível depois de entrar com Google.'}</small></div>
 ${aiState.error?`<p class="ai-error">${esc(aiState.error)}</p>`:''}
 ${r?`<div class="ai-result"><p><b>Por que esse pacote:</b> ${esc(r.summary)}</p>${r.clientNote?`<p><b>Frase para o cliente:</b> ${esc(r.clientNote)}</p>`:''}${r.questions?.length?`<div><b>Pergunte ao cliente:</b><ul>${r.questions.map(q=>`<li>${esc(q)}</li>`).join('')}</ul></div>`:''}${r.alternatives?.length?`<div class="ai-alts">${r.alternatives.map((a,i)=>`<div class="ai-alt"><div><b>${esc(a.label)}</b><small>${lines(a.items)||'—'} · ${money(quoteTotals({...draft(),items:Object.fromEntries(a.items.map(l=>[l.id,l.qty]))}).total)}</small><small>${esc(a.note)}</small></div><button type="button" class="btn secondary sm" data-action="ai-alt" data-index="${i}">Usar esta</button></div>`).join('')}</div>`:''}<p class="help">A sugestão já foi aplicada no orçamento abaixo. Revise antes de enviar.</p></div>`:''}
 </section>`;
}
async function runAiQuote(){
 const text=(aiState.text||'').trim();
 if(!leadsOnline()){toast('Entre com Google para usar a IA.');return}
 if(text.length<10){toast('Descreva a situação do cliente com um pouco mais de detalhe.');return}
 const q=draft();const cat=catalogFor(q.companyId);if(!cat.length){toast('Cadastre a tabela de preços primeiro.');return}
 aiState={...aiState,loading:true,error:''};render();
 try{
  const {data,error}=await window.OZCloud.client.functions.invoke('oz-ai-quote',{body:{description:text,company:brandName(orgName(q.companyId)),client:q.client,catalog:cat}});
  if(error){let msg='Não foi possível calcular agora.';try{const b=await error.context?.json?.();if(b?.error)msg=b.error}catch{}throw new Error(msg)}
  if(!data||!Array.isArray(data.items))throw new Error('Resposta inesperada da IA.');
  q.items=Object.fromEntries(data.items.map(l=>[l.id,l.qty]));q.travel=data.travel||0;q.rush=data.rush||0;q.discountType=data.discountType==='brl'?'brl':'pct';q.discount=data.discount||0;q.validDays=data.validDays||7;if(data.clientNote&&!q.notes)q.notes=data.clientNote;
  aiState={...aiState,loading:false,result:data,error:''};toast('Sugestão aplicada no orçamento.');
 }catch(err){aiState={...aiState,loading:false,error:err.message||'Falha ao calcular.'}}
 render();
}
document.addEventListener('input',e=>{if(e.target.matches?.('[data-ai-text]'))aiState.text=e.target.value});

/* ================================================================
   v5 — OZZY: tarefas por cliente (sem lotes), Kanban, tags, links,
   cobrança de aprovação e assistente Ozzy
   ================================================================ */
const TASK_TYPES=['Programar postagem','Reels','Story','Carrossel','Arte estática','Vídeo','Roteiro','Gravação','Motion','Reunião','Outro'];
const KANBAN=[['A fazer','A fazer'],['Em andamento','Em andamento'],['Aguardando gravação','Aguardando gravação'],['Aguardando aprovação','Aprovação'],['Ajustes','Ajustes'],['Concluído','Entregue ✓']];
let taskView=(()=>{try{return localStorage.getItem('ozzy-task-view')||'kanban'}catch{return 'kanban'}})();
let taskFilter={client:'all',tag:'all',q:''};
function allTags(){return [...new Set(db.tasks.flatMap(t=>Array.isArray(t.tags)?t.tags:[]))].sort((a,b)=>a.localeCompare(b,'pt-BR'))}
function tagHue(tag){let h=0;for(const c of String(tag))h=(h*31+c.charCodeAt(0))%360;return h}
function tagChip(tag,clickable=false){const h=tagHue(tag);return `<span class="tag-chip${clickable?' clickable':''}" style="--h:${h}" ${clickable?`data-action="tag-filter" data-tag="${esc(tag)}"`:''}>#${esc(tag)}</span>`}
function daysSince(iso){return iso?Math.max(0,Math.floor((Date.now()-new Date(iso).getTime())/86400000)):0}
function clientOf(t){return db.clients.find(c=>c.id===t.clientId)}
function approvalMsg(t){const c=clientOf(t);const n=c?firstName(c.name):'';const ok=n&&!BUSINESS_WORDS.test(n);return `Oi${ok?', '+n:''}! Tudo bem? Passando para lembrar da aprovação de "${t.title}". Se estiver tudo certo, é só me dar o ok que eu sigo com a programação.`}
function approvalNudge(t){if(t.status!=='Aguardando aprovação')return '';const d=daysSince(t.sentForApprovalAt||t.updatedAt||t.created);const c=clientOf(t);return `<div class="approval-wait ${d>=2?'late':''}"><span>⏳ ${d?`esperando há ${d} dia${d>1?'s':''}`:'enviado hoje'}</span>${c?waButton(c.contact,approvalMsg(t),'Cobrar'):''}</div>`}
function filteredTasks(){const q=taskFilter.q.toLowerCase();return tasks().filter(t=>(taskFilter.client==='all'||t.clientId===taskFilter.client)&&(taskFilter.tag==='all'||(t.tags||[]).includes(taskFilter.tag))&&`${t.title} ${clientName(t.clientId)} ${(t.tags||[]).join(' ')}`.toLowerCase().includes(q))}
function taskCard(t){const late=t.due&&t.status!=='Concluído'&&t.due<today();const links=(t.attachments||[]).length;const cl=Array.isArray(t.checklist)&&t.checklist.length?`✓ ${t.checklist.filter(z=>z.done).length}/${t.checklist.length}`:'';return `<article class="k-card ${t.priority==='Alta'?'high':''}" draggable="true" data-drag-task="${esc(t.id)}" data-opentask="${esc(t.id)}" tabindex="0" role="button" aria-label="Abrir tarefa ${esc(t.title)}"><div class="k-top"><span class="k-type">${esc(t.type||'Tarefa')}</span>${t.priority==='Alta'?'<span class="k-prio">Alta</span>':''}</div><b>${esc(t.title)}</b><small>${esc(clientName(t.clientId))}</small>${(t.tags||[]).length?`<div class="k-tags">${t.tags.map(x=>tagChip(x)).join('')}</div>`:''}<div class="k-foot"><span class="${late?'late':''}">${t.due?(late?'⚠ ':'')+shortDate(t.due):'Sem prazo'}</span><span>${links?'🔗 '+links+' ':''}${cl}</span></div>${approvalNudge(t)}</article>`}
function renderTasks2(){
 const list=filteredTasks();const clients=db.clients.filter(c=>inOrg(c));const tags=allTags();
 const toolbar=`<div class="task-toolbar reveal"><input class="field-control search-input" data-task-q value="${esc(taskFilter.q)}" placeholder="Buscar tarefa, cliente ou tag..." aria-label="Buscar tarefas"><select class="field-control" data-task-client aria-label="Filtrar por cliente"><option value="all">Todos os clientes</option>${clients.map(c=>`<option value="${esc(c.id)}" ${taskFilter.client===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select><select class="field-control" data-task-tag aria-label="Filtrar por tag"><option value="all">Todas as tags</option>${tags.map(x=>`<option value="${esc(x)}" ${taskFilter.tag===x?'selected':''}>#${esc(x)}</option>`).join('')}</select><div class="view-toggle" role="group" aria-label="Modo de visualização"><button type="button" class="${taskView==='kanban'?'active':''}" data-action="task-view" data-view="kanban" aria-pressed="${taskView==='kanban'}">▥ Kanban</button><button type="button" class="${taskView==='list'?'active':''}" data-action="task-view" data-view="list" aria-pressed="${taskView==='list'}">☰ Lista</button><button type="button" class="${taskView==='entregas'?'active':''}" data-action="task-view" data-view="entregas" aria-pressed="${taskView==='entregas'}">📦 Entregas</button></div></div>`;
 if(!tasks().length)return toolbar+empty('☷','Nenhuma tarefa ainda','Crie tarefas por cliente, com tags, links e prazos. Arraste entre as colunas para atualizar o status.','Nova tarefa','task-new');
 if(taskView==='entregas')return toolbar+renderDeliveries(list);
 if(taskView==='list'){const rows=[...list].sort((a,b)=>(a.status==='Concluído')-(b.status==='Concluído')||(a.due||'9999').localeCompare(b.due||'9999'));return toolbar+(rows.length?`<div class="table-wrap reveal"><table><thead><tr><th>Tarefa</th><th>Cliente</th><th>Tags</th><th>Prazo</th><th>Status</th></tr></thead><tbody>${rows.map(t=>`<tr class="clickable" data-opentask="${esc(t.id)}"><td><div class="task-name">${esc(t.title)}</div><small style="color:var(--muted)">${esc(t.type||'Tarefa')}${t.priority==='Alta'?' · prioridade alta':''}</small></td><td>${esc(clientName(t.clientId))}</td><td>${(t.tags||[]).map(x=>tagChip(x)).join(' ')}</td><td>${dateLabel(t.due)}</td><td>${badge(t.status)}${t.status==='Aguardando aprovação'?`<br><small style="color:var(--muted)">há ${daysSince(t.sentForApprovalAt||t.created)} dia(s)</small>`:''}</td></tr>`).join('')}</tbody></table></div>`:empty('☷','Nada com esses filtros','Limpe os filtros para ver todas as tarefas.'))}
 return toolbar+`<div class="kanban reveal">${KANBAN.map(([status,label])=>{const items=list.filter(t=>(t.status||'A fazer')===status).sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));return `<section class="k-col" data-drop-status="${esc(status)}"><header><strong>${esc(label)}</strong><span>${items.length}</span></header><div class="k-body">${items.map(taskCard).join('')}<button type="button" class="k-add" data-action="task-new" data-status="${esc(status)}">＋ Adicionar</button></div></section>`}).join('')}</div>`;
}
function bindKanban(){
 $$('.k-card').forEach(c=>{c.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',c.dataset.dragTask);e.dataTransfer.effectAllowed='move';c.classList.add('dragging')});c.addEventListener('dragend',()=>c.classList.remove('dragging'))});
 $$('.k-col').forEach(col=>{col.addEventListener('dragover',e=>{e.preventDefault();col.classList.add('drag-over')});col.addEventListener('dragleave',e=>{if(!col.contains(e.relatedTarget))col.classList.remove('drag-over')});col.addEventListener('drop',e=>{e.preventDefault();col.classList.remove('drag-over');moveTask(e.dataTransfer.getData('text/plain'),col.dataset.dropStatus)})});
}
function setTaskStatus(t,status){if(t.status===status)return false;t.status=status;t.updatedAt=new Date().toISOString();if(status==='Aguardando aprovação')t.sentForApprovalAt=t.updatedAt;if(status==='Concluído')t.completedAt=t.completedAt||t.updatedAt;else t.completedAt=null;return true}
function moveTask(id,status){const t=db.tasks.find(x=>x.id===id);if(!t||!statuses.includes(status))return;const was=t.status;if(setTaskStatus(t,status)){save();rerenderTasks();toast(`“${t.title}” → ${status==='Concluído'?'Entregue':status}`);if(status==='Concluído'&&was!=='Concluído')setTimeout(()=>deliveryCheck(t.clientId),350)}}
function rerenderTasks(){if(page==='tasks'){$('#page-content').innerHTML=renderTasks2();bindKanban()}else render()}
let pendingTaskStatus=null,pendingTaskClient=null;
function taskForm2(id=null){
 const x=db.tasks.find(t=>t.id===id);editId=x?.id||null;const comps=companyList();if(!comps.length){toast('Cadastre uma empresa primeiro.');return}
 const clients=db.clients.filter(c=>(activeOrg==='all'||c.companyId===activeOrg)&&(!c.archived||c.id===x?.clientId));
 const clientId=x?.clientId||pendingTaskClient||(taskFilter.client!=='all'?taskFilter.client:'');
 const companyId=x?.companyId||db.clients.find(c=>c.id===clientId)?.companyId||(activeOrg!=='all'?activeOrg:comps[0].id);
 const tags=allTags();
 const f=field('Título da tarefa','title',x?.title||'','text','required maxlength="140" placeholder="Ex.: Programar reels da semana"')+
  selectField('Cliente','clientId',`<option value="">Sem cliente (interna)</option>`+clients.map(c=>`<option value="${esc(c.id)}" ${c.id===clientId?'selected':''}>${esc(c.name)}</option>`).join('')+`<option value="__new">＋ Novo cliente…</option>`,clientId)+
  newClientBox()+
  selectField('Empresa','companyId',options(comps,companyId),companyId,'required')+
  selectField('Tipo','type',TASK_TYPES.map(v=>`<option ${v===(x?.type||'Programar postagem')?'selected':''}>${v}</option>`).join(''))+
  selectField('Status','status',statuses.map(s=>`<option value="${esc(s)}" ${s===(x?.status||pendingTaskStatus||'A fazer')?'selected':''}>${s==='Concluído'?'Entregue ✓':s}</option>`).join(''))+
  selectField('Prioridade','priority',['Baixa','Normal','Alta'].map(s=>`<option ${s===(x?.priority||'Normal')?'selected':''}>${s}</option>`).join(''))+
  field('Prazo','due',x?.due||'','date')+
  `<div class="form-field wide"><label for="f-tagsText">Tags (separe por vírgula)</label><input id="f-tagsText" name="tagsText" list="tag-list" value="${esc((x?.tags||[]).join(', '))}" placeholder="conteúdo orgânico, conteúdo tráfego" maxlength="200"><datalist id="tag-list">${tags.map(t=>`<option value="${esc(t)}">`).join('')}</datalist><span class="help">Use as tags para filtrar: ex. conteúdo orgânico, conteúdo tráfego, campanha de dezembro.</span></div>`+
  attachmentsField(x)+checklistField(x)+textArea('Observações / ajustes pedidos','notes',x?.notes||'');
 formWrap('task',x?'Editar tarefa':'Nova tarefa',f,!!x,!!x);
 if(x){const box=$('#entry-form .form-actions > div:last-child');box?.insertAdjacentHTML('afterbegin',`<button type="button" class="btn ghost" data-action="task-duplicate">Duplicar (+7 dias)</button>`)}
 pendingTaskStatus=null;pendingTaskClient=null;
}
function taskRecordFix(record,fd,old){
 const labels=String(fd.get('checklistText')||'').split(/\r?\n/).map(v=>v.trim()).filter(Boolean);if(labels.length>50)throw new Error('Limite de 50 etapas no checklist.');
 record.checklist=labels.map((label,i)=>({label:label.slice(0,180),done:fd.get('checkItem_'+i)==='on'}));delete record.checklistText;
 record.tags=[...new Set(String(fd.get('tagsText')||'').split(',').map(s=>s.trim().replace(/^#/,'').toLowerCase()).filter(Boolean))].slice(0,12).map(s=>s.slice(0,40));delete record.tagsText;
 if(record.clientId==='__new')record.clientId=clientFromTaskForm(fd,record.companyId).id;delete record.newClientName;delete record.newClientKind;
 const c=db.clients.find(c=>c.id===record.clientId);if(record.clientId&&!c)record.clientId='';if(c)record.companyId=c.companyId;
 delete record.batchId;const now=new Date().toISOString();record.updatedAt=now;
 if(record.status==='Aguardando aprovação'&&old?.status!=='Aguardando aprovação')record.sentForApprovalAt=now;
 record.completedAt=record.status==='Concluído'?(old?.completedAt||now):null;
 if(record.status==='Concluído'&&old?.status!=='Concluído'&&record.clientId){const cid=record.clientId;setTimeout(()=>deliveryCheck(cid),450)}
}
function duplicateTask(id){const t=db.tasks.find(x=>x.id===id);if(!t)return;const d=t.due?new Date(t.due+'T12:00:00'):new Date();d.setDate(d.getDate()+7);const copy={...structuredClone(t),id:uid(),status:'A fazer',due:d.toISOString().slice(0,10),created:new Date().toISOString(),completedAt:null,sentForApprovalAt:null,checklist:(t.checklist||[]).map(i=>({...i,done:false}))};db.tasks.push(copy);save();closeModal();rerenderTasks();toast('Tarefa duplicada para '+shortDate(copy.due)+'.')}
function renderClientDetail2(){
 const c=db.clients.find(x=>x.id===openedClient);if(!c){openedClient=null;return renderClients()}
 const ts=db.tasks.filter(t=>t.clientId===c.id);const open=ts.filter(t=>t.status!=='Concluído');const waiting=ts.filter(t=>t.status==='Aguardando aprovação');
 return `<button class="back-link" data-action="back-clients">← Voltar aos clientes</button><section class="panel reveal"><div class="batch-head"><div><p class="eyebrow">${esc(orgName(c.companyId))} · FICHA DO CLIENTE</p><h2>${esc(c.name)}</h2><p class="batch-note">${esc(c.services||'Serviços não informados')} · ${esc(c.contract||'Contrato não informado')}</p><p class="batch-note">${clientBadge(c)} ${esc(clientLifeNote(c))}</p><div class="batch-info"><span>${esc(c.contact||'Contato não informado')}</span>${waButton(c.contact,greeting(c.name),'Conversar')}<span>${open.length} tarefa(s) aberta(s)</span>${waiting.length?`<span class="chip yellow">${waiting.length} aguardando aprovação</span>`:''}</div></div><div class="client-action-row">${button('client-edit','Editar cliente',true)}<button class="btn" data-action="task-new" data-client="${esc(c.id)}">＋ Nova tarefa</button></div></div>${c.notes?`<p class="batch-note">${esc(c.notes)}</p>`:''}</section>
 <section class="panel reveal"><div class="panel-title"><h2>Links do cliente</h2>${button('client-edit','＋ Gerenciar links',true)}</div>${attachmentLinks(c)||'<p class="batch-note">Nenhum link. Adicione pastas do Drive, roteiros, identidade visual e acessos.</p>'}</section>
 ${clientDeliveryPanel(c,ts)}
 <div class="panel-title" style="margin-top:26px"><h2>Em andamento (${open.length})</h2><button class="btn secondary" data-action="client-tasks" data-client="${esc(c.id)}">Ver no Kanban →</button></div>
 ${open.length?`<div class="client-task-list">${[...open].sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')).map(taskCard).join('')}</div>`:empty('☷',ts.length?'Tudo entregue':'Nenhuma tarefa para este cliente',ts.length?'Nada em andamento para este cliente.':'Crie a primeira tarefa: roteiro, gravação, edição ou programação de postagem.')}
 ${deliveryList(ts.filter(t=>t.status==='Concluído'),'Entregas')}`;
}
function dashboardTasksPanel(){
 const ts=tasks().filter(t=>t.status!=='Concluído');const end=new Date();end.setDate(end.getDate()+7);const lim=end.toISOString().slice(0,10);
 const week=ts.filter(t=>t.due&&t.due<=lim).sort((a,b)=>a.due.localeCompare(b.due)).slice(0,7);
 const waiting=ts.filter(t=>t.status==='Aguardando aprovação').sort((a,b)=>(a.sentForApprovalAt||'').localeCompare(b.sentForApprovalAt||''));
 return `<div class="panel reveal"><div class="panel-title"><h2>Para esta semana</h2><button class="muted-link" data-navpage="tasks">Ver tarefas →</button></div>${week.length?`<div class="list-rows">${week.map(t=>`<div class="list-row clickable" data-opentask="${esc(t.id)}"><div class="row-main"><div class="row-symbol">${t.due<today()?'!':'✓'}</div><div class="row-text"><b>${esc(t.title)}</b><small>${esc(clientName(t.clientId))} · ${esc(t.type||'Tarefa')}</small></div></div><span class="small-date ${t.due<today()?'late':''}">${shortDate(t.due)}</span></div>`).join('')}</div>`:empty('✓','Semana livre','Nenhuma tarefa com prazo nos próximos 7 dias.','Nova tarefa','task-new')}</div>${waiting.length?`<div class="panel reveal"><div class="panel-title"><h2>Aguardando aprovação</h2><span class="chip yellow">${waiting.length}</span></div><div class="list-rows">${waiting.slice(0,6).map(t=>{const c=clientOf(t);return `<div class="list-row"><div class="row-main"><div class="row-symbol">⏳</div><div class="row-text"><b>${esc(t.title)}</b><small>${esc(clientName(t.clientId))} · há ${daysSince(t.sentForApprovalAt||t.created)} dia(s)</small></div></div>${c?waButton(c.contact,approvalMsg(t),'Cobrar'):''}</div>`}).join('')}</div></div>`:''}`;
}
document.addEventListener('input',e=>{if(e.target.matches?.('[data-task-q]')){taskFilter.q=e.target.value;const pos=e.target.selectionStart;rerenderTasks();const el=$('[data-task-q]');el?.focus();el?.setSelectionRange(pos,pos)}});
document.addEventListener('change',e=>{if(e.target.matches?.('[data-task-client]')){taskFilter.client=e.target.value;rerenderTasks()}else if(e.target.matches?.('[data-task-tag]')){taskFilter.tag=e.target.value;rerenderTasks()}else if(e.target.matches?.('#entry-form[data-kind="task"] select[name="clientId"]')){const c=db.clients.find(c=>c.id===e.target.value);const sel=$('#entry-form select[name="companyId"]');if(c&&sel)sel.value=c.companyId}});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('.k-card')){e.preventDefault();taskForm2(e.target.dataset.opentask)}});

/* ---------- Assistente Ozzy ---------- */
let ozzyChat=(()=>{try{return JSON.parse(sessionStorage.getItem('ozzy-chat'))||[]}catch{return []}})();let ozzyBusy=false;
function ozzyContext(){const comp=db.companies.find(c=>c.id===activeOrg);const clients=db.clients.filter(c=>inOrg(c)).slice(0,40).map(c=>({nome:c.name,empresa:brandName(orgName(c.companyId)),servicos:c.services||'',contrato:c.contract||''}));const open=tasks().filter(t=>t.status!=='Concluído').sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999')).slice(0,40).map(t=>({tarefa:t.title,cliente:clientName(t.clientId),tipo:t.type,status:t.status,prazo:t.due||null,tags:t.tags||[]}));return {empresaSelecionada:comp?brandName(comp.name):'Todas (Sōzza Studio e Komunica Mais)',nichosAcompanhados:digestSettings().niches,clientes:clients,tarefasAbertas:open,leadsNovosDoSite:leadsState.list.filter(l=>l.status==='Novo').length}}
function ozzyMd(text){let h=esc(text);h=h.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>').replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g,'$1<a href="$2" target="_blank" rel="noopener noreferrer">link</a>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/^#{1,4}\s*(.+)$/gm,'<b>$1</b>').replace(/^[-•]\s+/gm,'• ');return h.replace(/\n/g,'<br>')}
function ozzySplit(text){const m=String(text).match(/```ozzy-tarefas\s*([\s\S]*?)```/);let list=[];if(m){try{const arr=JSON.parse(m[1]);if(Array.isArray(arr))list=arr.filter(x=>x&&x.title).slice(0,20)}catch{}}return {body:String(text).replace(/```ozzy-tarefas[\s\S]*?```/,'').trim(),tasks:list}}
function ozzyMessagesHtml(){if(!ozzyChat.length)return `<div class="ozzy-empty"><b>Oi, Matheus! Eu sou o Ozzy.</b><p>Seu colega de produção. Posso trazer as novidades da semana para os seus nichos, montar calendário de postagens e organizar suas tarefas.</p></div>`;return ozzyChat.map((m,i)=>{if(m.role==='user')return `<div class="ozzy-msg me">${esc(m.content).replace(/\n/g,'<br>')}</div>`;const sp=ozzySplit(m.content);return `<div class="ozzy-msg bot">${ozzyMd(sp.body)}${m.sources?.length?`<div class="ozzy-sources">${m.sources.map(s=>`<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(String(s.title).slice(0,60))}</a>`).join('')}</div>`:''}${sp.tasks.length?`<div class="ozzy-tasks"><span>${sp.tasks.length} tarefa(s) sugerida(s)</span>${m.added?'<b>✓ Adicionadas</b>':`<button type="button" class="btn sm" data-action="ozzy-add-tasks" data-index="${i}">＋ Adicionar às tarefas</button>`}</div>`:''}</div>`}).join('')+(ozzyBusy?'<div class="ozzy-msg bot typing" aria-label="Ozzy está escrevendo"><span></span><span></span><span></span></div>':'')}
function ozzyRender(){const box=$('#ozzy-messages');if(box){box.innerHTML=ozzyMessagesHtml();box.scrollTop=box.scrollHeight}const btn=$('#ozzy-send');if(btn)btn.disabled=ozzyBusy}
function ozzyChips(){const c=db.companies.find(c=>c.id===activeOrg);const name=c?brandName(c.name):'meus nichos';const el=$('#ozzy-chips');if(el)el.innerHTML=[`Novidades da semana para ${name}`,'Ideias de pauta para meus clientes','Organize minha semana','Monte um calendário de postagens'].map(t=>`<button type="button" data-action="ozzy-chip" data-text="${esc(t)}">${esc(t)}</button>`).join('')}
function ozzyMount(){if(!OZ_AI||$('#ozzy-fab'))return;document.body.insertAdjacentHTML('beforeend',`<button type="button" id="ozzy-fab" class="ozzy-fab" aria-label="Abrir o assistente Ozzy" aria-expanded="false"><span class="ozzy-dot"></span>Ozzy</button><aside id="ozzy-panel" class="ozzy-panel" aria-label="Assistente Ozzy" hidden><header><div><b>Ozzy</b><small>seu colega de produção</small></div><div class="ozzy-head-actions"><button type="button" class="icon-button sm" data-action="ozzy-clear" title="Nova conversa" aria-label="Nova conversa">↺</button><button type="button" class="icon-button sm" data-action="ozzy-close" aria-label="Fechar">×</button></div></header><div id="ozzy-messages" class="ozzy-messages" aria-live="polite"></div><div class="ozzy-chips" id="ozzy-chips"></div><form id="ozzy-form" class="ozzy-form"><textarea id="ozzy-input" rows="2" maxlength="3000" placeholder="Pergunte ao Ozzy..." aria-label="Mensagem para o Ozzy"></textarea><button type="submit" id="ozzy-send" class="btn">Enviar</button></form></aside>`);
 $('#ozzy-fab').addEventListener('click',()=>{const p=$('#ozzy-panel');const open=p.hidden;p.hidden=!open;$('#ozzy-fab').setAttribute('aria-expanded',String(open));if(open){ozzyChips();ozzyRender();$('#ozzy-input').focus()}});
 $('#ozzy-input').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('#ozzy-form').requestSubmit()}});
}
async function ozzySend(text){text=String(text||'').trim();if(!text||ozzyBusy)return;if(!leadsOnline()){toast('Entre com Google para conversar com o Ozzy.');return}
 ozzyChat.push({role:'user',content:text});ozzyBusy=true;ozzyRender();
 try{const {data,error}=await window.OZCloud.client.functions.invoke('ozzy-chat',{body:{messages:ozzyChat.filter(m=>!String(m.content).startsWith('⚠ ')).map(m=>({role:m.role,content:m.content})),context:ozzyContext()}});if(error){let msg='O Ozzy não conseguiu responder agora.';try{const b=await error.context?.json?.();if(b?.error)msg=b.error}catch{}throw new Error(msg)}ozzyChat.push({role:'assistant',content:data.text,sources:data.sources||[]})}
 catch(err){ozzyChat.push({role:'assistant',content:'⚠ '+(err.message||'Falha ao falar com o Ozzy.')})}
 ozzyBusy=false;try{sessionStorage.setItem('ozzy-chat',JSON.stringify(ozzyChat.slice(-30)))}catch{}ozzyRender();
}
function ozzyAddTasks(i){const m=ozzyChat[i];if(!m||m.added)return;const list=ozzySplit(m.content).tasks;const comps=companyList();if(!comps.length)return;let n=0;
 for(const s of list){const c=db.clients.find(c=>c.name.trim().toLowerCase()===String(s.client||'').trim().toLowerCase());const due=/^\d{4}-\d{2}-\d{2}$/.test(s.due||'')?s.due:'';db.tasks.push({id:uid(),title:String(s.title).slice(0,140),clientId:c?.id||'',companyId:c?.companyId||(activeOrg!=='all'?activeOrg:comps[0].id),type:TASK_TYPES.includes(s.type)?s.type:'Outro',status:'A fazer',priority:'Normal',due,tags:(Array.isArray(s.tags)?s.tags:[]).map(t=>String(t).toLowerCase().slice(0,40)).slice(0,8),attachments:[],checklist:[],notes:'Sugerida pelo Ozzy.',created:new Date().toISOString()});n++}
 m.added=true;save();try{sessionStorage.setItem('ozzy-chat',JSON.stringify(ozzyChat.slice(-30)))}catch{}ozzyRender();if(page==='tasks'||page==='dashboard')render();toast(`${n} tarefa(s) adicionada(s).`)}
document.addEventListener('submit',e=>{if(e.target.matches?.('form#ozzy-form')){e.preventDefault();const t=$('#ozzy-input');const v=t.value;t.value='';ozzySend(v)}});
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-action^="ozzy-"]');if(!b||!b.closest('#ozzy-panel'))return;const a=b.dataset.action;if(a==='ozzy-close'){$('#ozzy-panel').hidden=true;$('#ozzy-fab').setAttribute('aria-expanded','false')}else if(a==='ozzy-clear'){ozzyChat=[];try{sessionStorage.removeItem('ozzy-chat')}catch{}ozzyRender()}else if(a==='ozzy-chip')ozzySend(b.dataset.text);else if(a==='ozzy-add-tasks')ozzyAddTasks(Number(b.dataset.index))});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#ozzy-panel')&&!$('#ozzy-panel').hidden&&$('#modal-layer')?.classList.contains('hidden')){$('#ozzy-panel').hidden=true;$('#ozzy-fab')?.setAttribute('aria-expanded','false')}});
function extraAction2(action,target){
 switch(action){
  case 'task-view':taskView=['list','entregas'].includes(target.dataset.view)?target.dataset.view:'kanban';try{localStorage.setItem('ozzy-task-view',taskView)}catch{}rerenderTasks();return true;
  case 'tag-filter':taskFilter.tag=target.dataset.tag;if(page!=='tasks')switchPage('tasks');else rerenderTasks();return true;
  case 'task-new':pendingTaskStatus=target.dataset.status||null;pendingTaskClient=target.dataset.client||(page==='clients'?openedClient:null);taskForm2();return true;
  case 'task-duplicate':duplicateTask(editId);return true;
  case 'delivery-delete':case 'delivery-wait':case 'delivery-close':return deliveryAction(action,target);
  case 'clients-archived':showArchivedClients=!showArchivedClients;render();return true;
  case 'client-tasks':taskFilter={client:target.dataset.client,tag:'all',q:''};taskView='kanban';switchPage('tasks');return true;
 }
 return false;
}
document.addEventListener('click',e=>{const m=$('#org-menu');if(m&&!m.classList.contains('hidden')&&!e.target.closest('#org-menu,#org-picker')){m.classList.add('hidden');$('#org-picker')?.setAttribute('aria-expanded','false')}});

/* Dados alterados fora do app (agente /ozzy no Claude Code): recarrega sem perder a tela */
window.addEventListener('oz-remote',e=>{const d=e.detail?.data;if(!dataValid(d))return;if(!$('#modal-layer')?.classList.contains('hidden')){setTimeout(()=>window.dispatchEvent(new CustomEvent('oz-remote',{detail:{data:d}})),4000);return}db=normalizeData(d);render();toast('Ozzy atualizado com novidades.')});

/* ---------- Clientes automáticos ----------
   - Oportunidade em "Fechado" vira cliente sozinha (app e bot do Telegram).
   - Tipo do cliente: Recorrente (fica) ou Temporário (sai da lista 5 dias depois dos serviços entregues).
   - "Entregue" = todas as tarefas do cliente concluídas (ou a data preenchida na ficha).
   - Sair = arquivar (não apaga nada; dá para ver em "Arquivados" e reativar).
   - Na "Nova tarefa" dá para criar um cliente novo direto no campo Cliente. */
const CLIENT_KINDS=['Recorrente','Temporário'];
const TEMP_CLIENT_DAYS=5;
let showArchivedClients=false,lifecycleSaveQueued=false;
function guessClientKind(txt){const s=String(txt||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');return /\b(mensal|mensalidade|recorrente|todo mes|por mes|\/mes|assinatura|fixo)\b/.test(s)?'Recorrente':'Temporário'}
function clientKindOf(c){return c?.kind==='Temporário'?'Temporário':'Recorrente'}
function reactivateClient(c){if(c&&c.archived){c.archived=false;c.archivedAt=null;c.deliveredAt='';c.deliveredAuto=false;c.reactivatedAt=new Date().toISOString()}}
function clientFromOpportunity(d,o,reactivate=false){
 if(!o||o.status!=='Fechado')return null;
 let c=o.convertedClientId&&d.clients.find(x=>x.id===o.convertedClientId);
 const name=String(o.name||'').trim();
 if(!c&&name)c=d.clients.find(x=>x.companyId===o.companyId&&x.name.trim().toLowerCase()===name.toLowerCase());
 if(!c){if(!name)return null;const kind=guessClientKind(`${o.service||''} ${o.notes||''}`);
  c={id:uid(),name,companyId:o.companyId||d.companies[0]?.id||'',contact:o.contact||'',services:o.service||'',contract:kind==='Recorrente'?'Mensal':'Avulso',kind,notes:o.notes||'',created:new Date().toISOString(),attachments:[],fromOpportunity:o.id};d.clients.push(c)}
 else if(reactivate)reactivateClient(c);
 if(!c.services&&o.service)c.services=o.service;if(!c.contact&&o.contact)c.contact=o.contact;
 o.convertedClientId=c.id;return c;
}
function clientDaysSince(isoDate){return Math.floor((Date.parse(today())-Date.parse(String(isoDate).slice(0,10)))/86400000)}
function clientLifecycle(d){
 if(!d||!Array.isArray(d.clients))return false;let changed=false;
 // Status é etapa, não tipo: tarefas antigas em "Roteiro" / "Em edição ou criação" passam para "Em andamento"
 for(const t of d.tasks||[])if(t.status==='Roteiro'||t.status==='Em edição ou criação'){t.status='Em andamento';changed=true}
 for(const o of d.opportunities||[])if(o.status==='Fechado'&&!o.convertedClientId&&!o.clientDeleted&&clientFromOpportunity(d,o))changed=true;
 for(const c of d.clients){
  if(c.archived||clientKindOf(c)!=='Temporário')continue;
  const ts=(d.tasks||[]).filter(t=>t.clientId===c.id);
  if(ts.length&&ts.every(t=>t.status==='Concluído')){
   // Reativado? Só conta entrega concluída depois da reativação.
   const last=ts.map(t=>String(t.completedAt||t.updatedAt||t.created||'')).sort().pop()||'';
   if(!c.deliveredAt&&(!c.reactivatedAt||last>c.reactivatedAt)){c.deliveredAt=(last||today()).slice(0,10);c.deliveredAuto=true;changed=true}
  }else if(c.deliveredAuto&&c.deliveredAt){c.deliveredAt='';c.deliveredAuto=false;changed=true}
  if(c.deliveredAt&&clientDaysSince(c.deliveredAt)>=TEMP_CLIENT_DAYS){c.archived=true;c.archivedAt=new Date().toISOString();changed=true}
 }
 if(changed&&!lifecycleSaveQueued){lifecycleSaveQueued=true;setTimeout(()=>{lifecycleSaveQueued=false;if(db)save()},1500)}
 return changed;
}
function clientLeaveDate(c){if(!c.deliveredAt)return '';const d=new Date(String(c.deliveredAt).slice(0,10)+'T12:00:00');d.setDate(d.getDate()+TEMP_CLIENT_DAYS);return d.toISOString().slice(0,10)}
function clientLifeNote(c){
 if(c.archived)return `Arquivado em ${shortDate(String(c.archivedAt||'').slice(0,10))}`;
 if(clientKindOf(c)==='Recorrente')return 'Fica na lista.';
 return c.deliveredAt?`Serviços entregues em ${shortDate(c.deliveredAt)} · sai da lista em ${shortDate(clientLeaveDate(c))}`:'Sai da lista 5 dias depois que os serviços forem entregues.';
}
function clientBadge(c){
 if(c.archived)return '<span class="chip">Arquivado</span>';
 return clientKindOf(c)==='Recorrente'?'<span class="chip green">Recorrente</span>':`<span class="chip yellow">Temporário${c.deliveredAt?' · sai '+esc(shortDate(clientLeaveDate(c))):''}</span>`;
}
function archivedToggle(){const n=db.clients.filter(c=>inOrg(c)&&c.archived).length;if(!n&&!showArchivedClients)return '';return `<button type="button" class="chip" data-action="clients-archived" style="cursor:pointer">${showArchivedClients?'← Voltar aos ativos':`Arquivados (${n})`}</button>`}
function clientKindFields(x){
 const k=x?clientKindOf(x):'Recorrente';
 return selectField('Tipo de cliente','kind',CLIENT_KINDS.map(v=>`<option ${v===k?'selected':''}>${v}</option>`).join(''),k)+
  `<div class="form-field"><label for="f-deliveredAt">Serviços entregues em</label><input id="f-deliveredAt" name="deliveredAt" type="date" value="${esc(x?.deliveredAt||'')}"><span class="help">Só para temporário: sai da lista 5 dias depois. Em branco, preenche sozinho quando todas as tarefas forem concluídas.</span></div>`+
  (x?.archived?selectField('Situação','archived','<option value="true" selected>Arquivado</option><option value="false">Reativar</option>','true'):'');
}
function clientRecordFix(record,old){
 record.kind=CLIENT_KINDS.includes(record.kind)?record.kind:'Recorrente';
 record.deliveredAt=/^\d{4}-\d{2}-\d{2}$/.test(record.deliveredAt||'')?record.deliveredAt:'';
 if(record.deliveredAt!==(old?.deliveredAt||''))record.deliveredAuto=false;
 if(old?.archived&&record.archived==='false'){record.archived=false;record.archivedAt=null;record.deliveredAt='';record.deliveredAuto=false;record.reactivatedAt=new Date().toISOString()}
 else record.archived=!!old?.archived;
}
function newClientBox(){
 return `<div class="form-field wide new-client-box" style="display:none"><label for="f-newClientName">Nome do novo cliente</label><input id="f-newClientName" name="newClientName" maxlength="110" placeholder="Ex.: Clínica Sorriso"><span class="help">Ele entra na aba Clientes, na empresa escolhida abaixo.</span></div>`+
  `<div class="form-field new-client-box" style="display:none"><label for="f-newClientKind">Tipo de cliente</label><select id="f-newClientKind" name="newClientKind">${CLIENT_KINDS.map(v=>`<option>${v}</option>`).join('')}</select></div>`;
}
function clientFromTaskForm(fd,companyId){
 const name=String(fd.get('newClientName')||'').trim().slice(0,110);
 if(!name)throw new Error('Digite o nome do novo cliente.');
 const comp=companyId||companyList()[0]?.id||'';
 let c=db.clients.find(x=>x.companyId===comp&&x.name.trim().toLowerCase()===name.toLowerCase());
 if(c){reactivateClient(c);return c}
 const kind=CLIENT_KINDS.includes(fd.get('newClientKind'))?fd.get('newClientKind'):'Recorrente';
 c={id:uid(),name,companyId:comp,contact:'',services:'',contract:kind==='Recorrente'?'Mensal':'Avulso',kind,notes:'',created:new Date().toISOString(),attachments:[]};
 db.clients.push(c);toast(`${name} adicionado em Clientes.`);return c;
}
/* ---------- Entregas ----------
   "Entregue" = status Concluído (no Kanban a coluna se chama "Entregue ✓").
   Cliente temporário com tudo entregue: o Ozzy pergunta se apaga agora ou espera os 5 dias (arquiva sozinho). */
function allDelivered(c){const ts=db.tasks.filter(t=>t.clientId===c.id);return ts.length>0&&ts.every(t=>t.status==='Concluído')}
function deliveryRow(t){
 const links=(t.attachments||[]).filter(a=>a&&a.url).map(a=>`<a href="${esc(a.url)}" target="_blank" rel="noopener" data-stop>${esc(a.name||'link')} ↗</a>`).join(' · ');
 return `<div class="list-row clickable" data-opentask="${esc(t.id)}" tabindex="0" role="button"><div class="row-main"><div class="row-symbol">✓</div><div class="row-text"><b>${esc(t.title)}</b><small>${esc(t.type||'Tarefa')}${links?' · '+links:''}</small></div></div><span class="small-date">${t.completedAt?shortDate(String(t.completedAt).slice(0,10)):'—'}</span></div>`;
}
const byDelivered=(a,b)=>String(b.completedAt||b.updatedAt||'').localeCompare(String(a.completedAt||a.updatedAt||''));
function deliveryList(items,title){
 if(!items.length)return '';
 return `<section class="panel reveal" style="margin-top:18px"><div class="panel-title"><h2>📦 ${esc(title)} (${items.length})</h2></div><div class="list-rows">${[...items].sort(byDelivered).map(deliveryRow).join('')}</div></section>`;
}
function deliveryActions(c){
 return `<div class="client-action-row" style="margin-top:12px"><button type="button" class="btn secondary" data-action="delivery-wait" data-client="${esc(c.id)}">Esperar 5 dias (arquiva sozinho)</button><button type="button" class="btn" style="background:#e5484d" data-action="delivery-delete" data-client="${esc(c.id)}">Apagar agora</button></div>`;
}
function clientDeliveryPanel(c,ts){
 if(c.archived||clientKindOf(c)!=='Temporário'||!ts.length||!ts.every(t=>t.status==='Concluído'))return '';
 return `<section class="panel reveal" style="border-color:#ff5a0055"><div class="panel-title"><h2>✅ Tudo entregue</h2></div><p class="batch-note">Cliente temporário. ${esc(clientLifeNote(c))}</p>${c.deliveryChoice==='esperar'?'<p class="batch-note">Você escolheu esperar os 5 dias.</p>':''}${deliveryActions(c)}</section>`;
}
function renderDeliveries(list){
 const done=list.filter(t=>t.status==='Concluído');
 if(!done.length)return empty('📦','Nenhuma entrega ainda','Quando você arrastar uma tarefa para "Entregue ✓", ela aparece aqui, separada por cliente.');
 const groups={};done.forEach(t=>(groups[t.clientId||'']||=[]).push(t));
 const keys=Object.keys(groups).sort((a,b)=>byDelivered(groups[a].sort(byDelivered)[0],groups[b].sort(byDelivered)[0]));
 return `<div class="reveal">${keys.map(k=>{const c=db.clients.find(x=>x.id===k);const items=groups[k];
  const head=c?`<div><h2 style="margin:0">${esc(c.name)}</h2><p class="batch-note" style="margin:6px 0 0">${clientBadge(c)} ${esc(clientLifeNote(c))}</p></div>`:'<h2 style="margin:0">Internas (sem cliente)</h2>';
  const acts=c&&!c.archived&&clientKindOf(c)==='Temporário'&&allDelivered(c)?deliveryActions(c):'';
  return `<section class="panel" style="margin-bottom:16px"><div class="panel-title" style="align-items:flex-start">${head}<span class="chip">${items.length} entrega(s)</span></div><div class="list-rows">${items.sort(byDelivered).map(deliveryRow).join('')}</div>${acts}</section>`}).join('')}</div>`;
}
function closeDeliveryDialog(){document.getElementById('oz-delivery-dialog')?.remove()}
function deliveryCheck(clientId){
 const c=db.clients.find(x=>x.id===clientId);
 if(!c||c.archived||clientKindOf(c)!=='Temporário'||!allDelivered(c))return;
 closeDeliveryDialog();
 const n=db.tasks.filter(t=>t.clientId===c.id).length;
 document.body.insertAdjacentHTML('beforeend',`<div id="oz-delivery-dialog" role="dialog" aria-modal="true" aria-labelledby="oz-dd-title" style="position:fixed;inset:0;z-index:9999;background:#000a"><div class="panel" style="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100vw - 36px));box-sizing:border-box;margin:0"><p class="eyebrow">ENTREGA CONCLUÍDA</p><h2 id="oz-dd-title" style="margin:4px 0 10px">Tudo entregue para ${esc(c.name)} 🎉</h2><p class="batch-note">${n} entrega(s) feitas. ${esc(c.name)} é cliente <b>temporário</b>: quer apagar agora ou esperar? Se esperar, o Ozzy arquiva sozinho em 5 dias.</p>${deliveryActions(c)}<p style="text-align:center;margin:10px 0 0"><button type="button" class="muted-link" data-action="delivery-close">Decidir depois</button></p></div></div>`);
 document.querySelector('#oz-delivery-dialog [data-action="delivery-wait"]')?.focus();
}
function deleteClientNow(id){
 const c=db.clients.find(x=>x.id===id);if(!c)return;
 const n=db.tasks.filter(t=>t.clientId===id).length;
 if(!confirm(`Apagar ${c.name} e ${n} entrega(s) do Ozzy? Isso não dá para desfazer.\n(O card no Comercial continua lá, como histórico.)`))return;
 db.tasks=db.tasks.filter(t=>t.clientId!==id);
 db.clients=db.clients.filter(x=>x.id!==id);
 (db.opportunities||[]).forEach(o=>{if(o.convertedClientId===id){o.convertedClientId='';o.clientDeleted=true}});
 if(openedClient===id)openedClient=null;
 closeDeliveryDialog();save();render();toast(`${c.name} apagado.`);
}
function deliveryAction(action,target){
 const id=target.dataset.client;
 if(action==='delivery-delete'){deleteClientNow(id);return true}
 if(action==='delivery-wait'){const c=db.clients.find(x=>x.id===id);if(c){c.deliveryChoice='esperar';save()}closeDeliveryDialog();render();toast(c?`Ok! ${c.name} sai da lista sozinho em 5 dias.`:'Ok!');return true}
 if(action==='delivery-close'){closeDeliveryDialog();return true}
 return false;
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.getElementById('oz-delivery-dialog'))closeDeliveryDialog()});

document.addEventListener('change',e=>{
 if(e.target?.name!=='clientId'||!e.target.closest('#entry-form'))return;
 const isNew=e.target.value==='__new';
 document.querySelectorAll('#entry-form .new-client-box').forEach(b=>b.style.display=isNew?"":"none");
 const inp=document.getElementById('f-newClientName');if(inp){inp.required=isNew;if(isNew)setTimeout(()=>inp.focus(),30)}
});

db=load();
document.addEventListener('click',e=>{if(e.target.closest('a[data-stop]'))return;let target=e.target.closest('[data-set-theme],[data-new-opportunity-stage],[data-close],[data-action],[data-org],[data-page],[data-navpage],[data-openbatch],[data-opentask],[data-openclient],[data-opencompany],[data-openevent],[data-openopportunity],[data-day]');if(!target)return;if(target.dataset.setTheme){setTheme(target.dataset.setTheme);return}if(target.dataset.newOpportunityStage){opportunityForm(null,target.dataset.newOpportunityStage);return}if(target.dataset.close){closeModal();return}if(target.dataset.action){if(extraAction2(target.dataset.action,target)||extraAction(target.dataset.action,target))return;if(target.dataset.action==='convert-opportunity'&&target.dataset.convertId){convertOpportunity(target.dataset.convertId);return}doAction(target.dataset.action);return}if(target.dataset.org){activeOrg=target.dataset.org;openedBatch=null;render();$('#org-menu').classList.add('hidden');$('#org-picker').setAttribute('aria-expanded','false');return}if(target.dataset.page){switchPage(target.dataset.page);return}if(target.dataset.navpage){switchPage(target.dataset.navpage);return}if(target.dataset.openopportunity){if(e.target.closest('select,button,label,a'))return;opportunityForm(target.dataset.openopportunity);return}if(target.dataset.openbatch){openedClient=null;openedBatch=target.dataset.openbatch;page='batches';setHeader('Lotes de produção','Acompanhe as entregas deste lote.','PRODUÇÃO',button('batch-new','＋ Novo lote'));$('#page-content').innerHTML=renderBatchDetail();window.scrollTo({top:0,behavior:'smooth'});return}if(target.dataset.opentask){if(e.target.closest('a,button:not(.k-card)'))return;taskForm2(target.dataset.opentask);return}if(target.dataset.openclient){openedClient=target.dataset.openclient;page='clients';search='';setHeader('Clientes','Acompanhe as etapas e os arquivos deste cliente.','RELACIONAMENTO',button('client-new','＋ Novo cliente'));$('#page-content').innerHTML=renderClientDetail2();window.scrollTo({top:0,behavior:'smooth'});return}if(target.dataset.opencompany){companyForm(target.dataset.opencompany);return}if(target.dataset.openevent){eventForm(target.dataset.openevent);return}if(target.dataset.day){calendarDate=target.dataset.day;eventForm(null,calendarDate);return}});
document.addEventListener('submit',e=>{if(e.target.id==='entry-form'){e.preventDefault();saveForm(e.target)}});
document.addEventListener('change',e=>{if(e.target.matches('[data-workflow-batch]')){const b=db.batches.find(x=>x.id===e.target.dataset.workflowBatch);const key=e.target.dataset.workflowStep;if(b&&workflowSteps.some(([k])=>k===key)){b.workflow={...b.workflow,[key]:e.target.checked};save();$('#page-content').innerHTML=renderClientDetail2();toast('Etapa atualizada.')}return}if(e.target.matches('[data-commercial-search]')){commercialSearch=e.target.value;$('#page-content').innerHTML=renderCommercial();bindCommercialDrag();return}if(e.target.matches('[data-statusfilter]')){statusFilter=e.target.value;render()}if(e.target.matches('#import-json'))importData(e.target.files?.[0]);if(e.target.matches('[data-opportunity-move]')){moveOpportunity(e.target.dataset.opportunityMove,e.target.value);return}if(e.target.matches('select[name="companyId"]')&&e.target.closest('form[data-kind="batch"]')){const select=e.target.closest('form').querySelector('select[name="clientId"]');let clients=db.clients.filter(c=>c.companyId===e.target.value);select.innerHTML=options(clients,'',true)}});
document.addEventListener('input',e=>{if(e.target.matches('[data-commercial-search]')){commercialSearch=e.target.value;const pos=e.target.selectionStart;$('#page-content').innerHTML=renderCommercial();const el=$('[data-commercial-search]');el?.focus();el?.setSelectionRange(pos,pos);bindCommercialDrag();return}if(e.target.matches('[data-search]')){search=e.target.value;let p=e.target.selectionStart;let end=e.target.selectionEnd;const focused=e.target;if(page==='batches')$('#page-content').innerHTML=renderBatches();else if(page==='tasks')$('#page-content').innerHTML=renderTasks();else if(page==='clients')$('#page-content').innerHTML=renderClients();let next=$('[data-search]');next?.focus();next?.setSelectionRange(p,end)}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeModal();$('#org-menu').classList.add('hidden')}if((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-openbatch],[data-openevent],[data-openopportunity]')){e.preventDefault();e.target.click()}});
$('#org-picker').addEventListener('click',()=>{let m=$('#org-menu');m.classList.toggle('hidden');$('#org-picker').setAttribute('aria-expanded',String(!m.classList.contains('hidden')))});
$('#menu-toggle').addEventListener('click',()=>{$('#sidebar').classList.add('open');$('#sidebar-backdrop').classList.add('show')});$('#sidebar-backdrop').addEventListener('click',()=>{$('#sidebar').classList.remove('open');$('#sidebar-backdrop').classList.remove('show')});$('#top-create').addEventListener('click',()=>page==='commercial'?opportunityForm():page==='quotes'?catalogEditor():taskForm2());$('#today-label').textContent=new Date().toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'long'});document.addEventListener('scroll',()=>{let max=document.documentElement.scrollHeight-innerHeight;$('#progress').style.transform=`scaleX(${max>0?scrollY/max:0})`},{passive:true});let hash=location.hash.slice(1);if(['dashboard','commercial','leads','quotes','batches','tasks','calendar','clients','companies','settings'].includes(hash))page=hash;if(page==='batches')page='tasks';$$('.nav-link').forEach(n=>n.classList.toggle('active',n.dataset.page===page));window.addEventListener('oz-ready',event=>{const d=event.detail||{};persistenceMode=d.mode||'demo';cloudUser=d.user||null;db=dataValid(d.data)?normalizeData(d.data):load();leadsState.loaded=false;leadsState.lastFetch=0;fetchLeads(true);activeOrg='all';$('#current-user-label').textContent=cloudUser?.email||'Meu espaço';$('#current-mode-label').textContent=persistenceMode==='cloud'?'Conectado à nuvem':'Modo demonstração';const note=$('.local-note');if(note){const label=note.querySelector('b'),description=note.querySelector('small');if(label)label.textContent=persistenceMode==='cloud'?'Conectado à nuvem':'Modo de demonstração';if(description)description.textContent=persistenceMode==='cloud'?'Dados salvos no Supabase':'Salvo apenas neste navegador';}$('#footer-mode').textContent=persistenceMode==='cloud'?'Dados sincronizados no Supabase':'Demonstração local — sem sincronização';render();ozzyMount();});
})();
