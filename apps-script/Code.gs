/* InTeam première — bind dit project aan een PRIVATE Google Sheet. */
const HEADERS_ = ['Naam','E-mail','Evenement','Max plaatsen','Sleutel','Persoonlijke link','Antwoord','Aantal','Gezelschap','Bijgewerkt','Uitnodiging verstuurd','Bevestigingsmail','Actief','Verzendstatus','Voornaam','Achternaam'];
function onOpen() {
  SpreadsheetApp.getUi().createMenu('InTeam première')
    .addItem('Beheer openen', 'openAdmin_')
    .addSeparator()
    .addItem('1. Werkboek instellen / bijwerken', 'setup_')
    .addItem('2. Links genereren', 'generateLinks_')
    .addItem('3. Uitnodigingen geselecteerde rijen versturen', 'sendSelected_')
    .addItem('Bevestigingsmails verwerken', 'sendConfirmations_').addToUi();
}
function setup_() {
  const props=PropertiesService.getScriptProperties(),sender=Session.getEffectiveUser().getEmail();
  if(!sender) throw new Error('Meld aan met het InTeam-account.');
  const previous=props.getProperty('SENDER_EMAIL');
  if(previous&&previous!==sender) throw new Error('Bijwerken en triggers installeren moet vanuit '+previous+'.');
  props.setProperty('SENDER_EMAIL',sender);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', ss.getId());
  createSheet_(ss,'Gasten', [HEADERS_]);
  createSheet_(ss,'Pers',[['ID','Voornaam','Achternaam','Medium','E-mail','Evenement','Plaatsen','Opmerking']]);
  ensureGuestNames_();
  createSheet_(ss,'Evenementen', [['Code','Naam','Datum en uur','Locatie','Adres','Antwoorddeadline','Capaciteit','Open','Voorstelling','Mailopmaak','Persquotum','Zaalplan']]);
  createSheet_(ss,'Instellingen', [['Instelling','Waarde'],['Publieke URL',''],['Afzendernaam','InTeam Producties'],['Antwoordadres','premiere@inteam-producties.be'],['Verzenden actief',false]]);
  createSheet_(ss,'Mailwachtrij', [QUEUE_HEADERS_]);
  createSheet_(ss,'Logboek', [['Tijdstip','Beheerder','Actie','Details']]);
  const triggers=ScriptApp.getProjectTriggers();
  triggers.filter(t=>t.getHandlerFunction()==='sendConfirmations_').forEach(t=>ScriptApp.deleteTrigger(t));
  if (!triggers.some(t=>t.getHandlerFunction()==='processMailQueue_')) ScriptApp.newTrigger('processMailQueue_').timeBased().everyMinutes(10).create();
  ss.toast('Werkboek gereed. Open InTeam première → Beheer openen. Bestaande instellingen zijn behouden.');
}
function createSheet_(ss,name,data) {
  if (ss.getSheetByName(name)) return;
  const s=ss.insertSheet(name); s.getRange(1,1,data.length,data[0].length).setValues(data); s.setFrozenRows(1);
  s.getRange(1,1,1,data[0].length).setBackground('#321854').setFontColor('#ffffff').setFontWeight('bold'); s.autoResizeColumns(1,data[0].length);
}
function book_() { const id=(typeof currentWorkbookId_==='function'?currentWorkbookId_():'')||PropertiesService.getScriptProperties().getProperty('SHEET_ID'); if(!id) throw new Error('Het gastenbeheer is nog niet ingesteld.'); return SpreadsheetApp.openById(id); }
function rows_(name) { if(name==='Evenementen'&&typeof eventIndex_==='function')return eventIndex_();return (name==='Gasten'?guestSheet_():book_().getSheetByName(name)).getDataRange().getValues(); }
// Internal indexes remain stable; the visible Gasten columns are resolved by header name.
function guestNames_(r) {
  const legacy=String(r[0]||'').trim(),parts=legacy.split(/\s+/);
  const explicit=String(r[14]||'').trim()!==''||String(r[15]||'').trim()!=='';
  const firstName=explicit?String(r[14]||'').trim():(parts.shift()||'');
  const lastName=explicit?String(r[15]||'').trim():parts.join(' ');
  return {firstName,lastName,name:[firstName,lastName].filter(Boolean).join(' ')};
}
function ensureGuestNames_() {
  const sheet=guestSheet_(),rs=rows_('Gasten');
  if(rs[0]?.[14]==='Voornaam'&&rs[0]?.[15]==='Achternaam')return;
  if(sheet.getMaxColumns()<16)sheet.insertColumnsAfter(sheet.getMaxColumns(),16-sheet.getMaxColumns());
  const names=rs.map((r,i)=>i===0?['Voornaam','Achternaam']:(()=>{const n=guestNames_(r);return [textCell_(n.firstName),textCell_(n.lastName)];})());
  sheet.getRange(1,15,names.length,2).setValues(names);
}
function config_() { return Object.fromEntries(rows_('Instellingen').slice(1).map(r=>[r[0],r[1]])); }
function truth_(v) { return v===true || String(v).toLowerCase()==='true' || String(v).toLowerCase()==='ja'; }
function locked_(fn) { const l=LockService.getScriptLock(); if(!l.tryLock(20000))throw new Error('Het beheer is nog bezig met een andere wijziging. Wacht even en vernieuw de gegevens voordat je opnieuw probeert.'); try { return fn(); } finally { try { SpreadsheetApp.flush(); } finally { l.releaseLock(); } } }
function event_(code) {
  const r=typeof eventRow_==='function'?eventRow_(code):rows_('Evenementen').slice(1).find(r=>r[0]===code);
  if(!r) throw new Error('Dit evenement is niet beschikbaar.');
  const title=String(r[8]||(['antwerpen','gent'].includes(r[0])?'Everybody’s Talking About Jamie':r[1]));
  const design=createMailEngine_().normalize(r[9]?JSON.parse(r[9]):{});
  return {title,design,code:r[0],name:String(r[1]),date:String(r[2]),venue:String(r[3]),address:String(r[4]),deadline:r[5] ? new Date(r[5]).getTime():null,capacity:Number(r[6]),pressQuota:Math.max(0,Number(r[10])||0),seatingLayout:String(r[11]||'')||(/arenberg/i.test(String(r[3]))?'arenberg-jamie-2026-v1':''),open:truth_(r[7])};
}
function isReserve_(r){return String(r[17]||'').trim().toLowerCase()==='reserve';}
function paidTickets_(r,count){const paid=Number(r[19]||0),max=Number(r[3]);if(!Number.isInteger(paid)||paid<0||paid>max)throw new Error('Controleer het aantal betalende extra tickets.');return count===undefined?paid:Math.max(0,Number(count)-(max-paid));}
function guestIssues_(r){const issues=[];if(!String(r[15]||'').trim()&&r.length>=19)issues.push('Achternaam ontbreekt');if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(r[1]||'').trim()))issues.push('Controleer e-mailadres');return issues;}
function validateGuest_(r) {
  paidTickets_(r);
  if(isReserve_(r))throw new Error('Reserve: verplaats deze persoon eerst naar de genodigden.');
  if(r.length>=19&&guestIssues_(r).length)throw new Error('Controle nodig: '+guestIssues_(r).join('; '));
  if(!String(r[0]).trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r[1]).trim())) throw new Error('Vul een naam en geldig e-mailadres in.');
  if(!Number.isInteger(Number(r[3])) || Number(r[3])<1 || Number(r[3])>20) throw new Error('Max plaatsen moet een geheel getal van 1 tot 20 zijn.');
  if(typeof EVENT_CONTEXT_CODE_!=='undefined'&&EVENT_ADMIN_CONTEXT_&&EVENT_CONTEXT_CODE_&&r[2]!==EVENT_CONTEXT_CODE_)throw new Error('Gebruik de evenementcode van de actieve voorstelling: '+EVENT_CONTEXT_CODE_);
  if(typeof EVENT_BOOK_CODE_!=='undefined'&&EVENT_BOOK_CODE_&&r[2]!==EVENT_BOOK_CODE_)throw new Error('Gebruik de evenementcode van dit werkbestand: '+EVENT_BOOK_CODE_);
  event_(r[2]);
}
function baseUrl_(cfg) { const url=String(cfg['Publieke URL']||ScriptApp.getService().getUrl()||''); if(!/^https:\/\/[^?#]+$/.test(url)) throw new Error('Stel een publieke HTTPS-URL zonder parameters in.'); return url; }
function generateLinks_() {
  locked_(()=>{
    const cfg=config_(),base=baseUrl_(cfg),s=guestSheet_(),rs=rows_('Gasten'); let n=0;
    for(let i=1;i<rs.length;i++) {
      const r=rs[i]; if(!r[0]&&!r[1]) continue;
      try { validateGuest_(r); if(!r[4]) { r[4]=Utilities.getUuid()+Utilities.getUuid(); r[12]=true; } r[5]=base+'?uitnodiging='+encodeURIComponent(r[4]); if(!r[13]) r[13]='Link gereed'; s.getRange(i+1,1,1,14).setValues([r.slice(0,14)]); n++; }
      catch(e) { s.getRange(i+1,14).setValue(e.message); }
    }
    SpreadsheetApp.getActiveSpreadsheet().toast(n+' persoonlijke links gereed.');
  });
}
function findGuest_(token){return typeof findGuestAcrossWorkbooks_==='function'?findGuestAcrossWorkbooks_(token):findGuestInBook_(token);}
function findGuestInBook_(token) {
  if(typeof token!=='string'|| !/^[a-f0-9-]{72}$/.test(token)) throw new Error('Deze uitnodigingslink is ongeldig. Gebruik de volledige link uit je mail.');
  const rs=rows_('Gasten'),i=rs.findIndex((r,i)=>i>0&&r[4]===token&&truth_(r[12])&&!isReserve_(r)&&!guestIssues_(r).length);
  if(i<1) throw new Error('Deze uitnodiging is niet beschikbaar. Neem contact op met InTeam Producties.');
  return {r:rs[i],row:i+1,all:rs};
}
function invitationEvent_(r,ev,now) {const w=ev.design.workflow||{},start=Date.parse(w.reserveStart),end=Date.parse(w.reserveDeadline),sent=r[10] instanceof Date?r[10].getTime():NaN;now=now===undefined?Date.now():now;const second=Number.isFinite(start)&&Number.isFinite(end)&&now>=start&&(!Number.isFinite(sent)||sent>=start);return second?{...ev,deadline:end}:ev;}
function invitationDeadlineText_(deadline){return deadline===null?'':new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(new Date(deadline))+' om '+new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(deadline))+' uur';}
function view_(r,ev) { ev=invitationEvent_(r,ev);const timing=createMailEngine_().timing(ev.design);const guestEvent={...ev,practical:{foyer:ev.design.foyerTime||'',tickets:ev.design.ticketDeadlineTime||'',start:timing.aanvang||'',end:timing.einduur||'',pause:20},design:{background:ev.design.background,accent:ev.design.accent,textColor:ev.design.textColor,imageUrl:ev.design.imageUrl,welcome:ev.design.welcome}};const names=guestNames_(r);return {name:names.firstName,firstName:names.firstName,lastName:names.lastName,fullName:names.name,max:Number(r[3]),paidTickets:paidTickets_(r),status:String(r[6]||''),count:Number(r[7]||1),companions:String(r[8]||''),event:guestEvent,closed:!ev.open||(ev.deadline!==null&&(!Number.isFinite(ev.deadline)||Date.now()>ev.deadline))}; }
function getInvitation(token) { const g=findGuest_(token); return view_(g.r,event_(g.r[2])); }
function saveReservation(token,payload) {
  return locked_(()=>{
    const g=findGuest_(token),r=g.r,ev=event_(r[2]);
    if(view_(r,ev).closed) throw new Error('De reservaties voor deze première zijn gesloten.');
    if(!payload||!['Ja','Nee'].includes(payload.status)) throw new Error('Kies of je aanwezig bent.');
    const count=payload.status==='Nee'?0:Number(payload.count),max=Number(r[3]);
    if(!Number.isInteger(max)||max<1||!Number.isInteger(count)||count<0||(payload.status==='Ja'&&count<1)||count>max) throw new Error('Dit aantal valt buiten je uitnodiging.');
    const companions=payload.status==='Ja'?String(payload.companions||'').trim():'';
    if(companions.length>500) throw new Error('Gebruik maximaal 500 tekens voor je gezelschap.');
    if(!Number.isFinite(ev.capacity)||ev.capacity<0) throw new Error('De zaalcapaciteit is niet correct ingesteld.');
    const used=g.all.slice(1).reduce((n,x,i)=>n+(i+2!==g.row&&x[2]===r[2]&&x[6]==='Ja'&&!isReserve_(x)?Number(x[7])||0:0),0);
    if(ev.capacity>0 && used+pressSeats_(r[2])+count>ev.capacity) throw new Error('Er zijn onvoldoende plaatsen beschikbaar. Neem contact op met InTeam Producties.');
    const changed=r[6]!==payload.status || Number(r[7])!==count || String(r[8]||'')!==companions;
    if(changed) {
      r[6]=payload.status;r[7]=count;r[8]=companions;r[9]=new Date();r[11]='Te versturen';
      // Apostrophe prevents user text from becoming a spreadsheet formula.
      const stored=r.slice(); if(/^[=+@\-]/.test(companions)) stored[8]="'"+companions;
      guestSheet_().getRange(g.row,1,1,14).setValues([stored.slice(0,14)]);
    }
    if(typeof updateWorkbookOverview_==='function')updateWorkbookOverview_();
    return {invitation:view_(r,ev),message:payload.status==='Ja'?'Je reservatie is bevestigd.':'Je afmelding is opgeslagen.'};
  });
}
function esc_(v) { return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function mailOptions_(r,confirmation,cfg,reminder,explicitType) {
  const ev=invitationEvent_(r,event_(r[2])),type=explicitType|| (confirmation?(r[6]==='Ja'?'bevestiging':'afmelding'):(reminder?'herinnering':'uitnodiging'));
  const names=guestNames_(r),vars={naam:names.firstName,voornaam:names.firstName,achternaam:names.lastName,volledigenaam:names.name,voorstelling:ev.title,premiere:ev.name,datum:ev.date,locatie:ev.venue,adres:ev.address,aantal:r[7],maxplaatsen:r[3],betalendetickets:paidTickets_(r),vrijkaarten:Number(r[3])-paidTickets_(r),betalendbevestigd:paidTickets_(r,r[7]),antwoorddeadline:invitationDeadlineText_(ev.deadline),link:r[5]};
  const rendered=createMailEngine_().render(ev.design,type,vars);
  return Object.assign(rendered,{to:String(r[1]).trim(),name:String(cfg.Afzendernaam||'InTeam Producties'),from:'premiere@inteam-producties.be',replyTo:'premiere@inteam-producties.be'});
}
function relayRequest_(method,path,payload) {
  const props=PropertiesService.getScriptProperties(),base=String(props.getProperty('MAIL_RELAY_URL')||'').replace(/\/$/,''),secret=props.getProperty('MAIL_RELAY_SECRET')||'';
  if(!/^https:\/\/[^?#]+$/.test(base)||secret.length<32) throw new Error('De one.com-verzendservice is nog niet gekoppeld.');
  const body=payload?JSON.stringify(payload):'',stamp=String(Math.floor(Date.now()/1000));
  const signature=Utilities.computeHmacSha256Signature(method+'\n'+path+'\n'+stamp+'\n'+body,secret,Utilities.Charset.UTF_8).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');
  const options={method:method.toLowerCase(),headers:{'X-Jamie-Timestamp':stamp,'X-Jamie-Signature':signature},muteHttpExceptions:true,followRedirects:false};
  if(body){options.contentType='application/json; charset=utf-8';options.payload=Utilities.newBlob(body,'application/json').getBytes();}
  const response=UrlFetchApp.fetch(base+path+'.php',options);
  if(response.getResponseCode()!==200){const error=new Error('Verzendservice gaf fout '+response.getResponseCode()+'. Controleer de mailstatus voor je opnieuw verstuurt.');error.rateLimited=response.getResponseCode()===429;throw error;}
  const result=JSON.parse(response.getContentText());
  if(result.sender!=='premiere@inteam-producties.be') throw new Error('Onverwacht afzenderadres van de verzendservice.');
  return result;
}
function mailStatus_() {
  try {const r=relayRequest_('GET','/status');if(!Number.isInteger(r.remaining)||r.remaining<0||r.configured!==true)throw new Error('Ongeldige servicestatus.');return {ready:true,remaining:r.remaining,sender:r.sender,limits:r.limits||null,archive:r.archive||null,sent:r.sent&&Number.isInteger(r.sent.today)&&r.sent.today>=0&&Number.isInteger(r.sent.week)&&r.sent.week>=0?r.sent:null};}
  catch(e){return {ready:false,remaining:0,sender:'premiere@inteam-producties.be',message:'Verzendservice niet bereikbaar of nog niet gekoppeld.'};}
}
function mailQuota_() {const s=mailStatus_();if(!s.ready)throw new Error(s.message);return s.remaining;}
function mail_(r,confirmation,cfg,reminder,jobId,explicitType) {
  const options=mailOptions_(r,confirmation,cfg,reminder,explicitType);
  const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(r[4])+'|'+String(r[9])+'|'+(confirmation?'bevestiging':'uitnodiging')).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join('');
  const result=relayRequest_('POST','/send',{id:jobId||digest,to:options.to,name:options.name,subject:options.subject,body:options.body,htmlBody:options.htmlBody,...(confirmation?{bccPremiere:true}:{})});
  if(result.accepted!==true) throw new Error('Geen verzendbevestiging ontvangen. Controleer de mailstatus.');
}

function sendSelected_() {
  const s=SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if(s.getName()!=='Gasten') throw new Error('Selecteer de gastenrijen op Gasten.');
  const selection=s.getActiveRange(),keys=[];
  for(let row=Math.max(2,selection.getRow());row<=selection.getLastRow();row++) keys.push(String(guestSheet_().getRange(row,5).getValue()));
  const result=locked_(()=>queueGuests_(keys,'uitnodiging'));
  SpreadsheetApp.getActiveSpreadsheet().toast(result.added+' uitnodigingen klaargezet; '+result.skipped.length+' overgeslagen.');
}
function sendConfirmations_() {
  assertSender_();
  if(!truth_(config_()['Verzenden actief'])||mailQuota_()<1)return;
  const start=Date.now();
  for(let processed=0;processed<15&&Date.now()-start<45000;processed++) {
    const claim=locked_(()=>{
      const cfg=config_();if(!truth_(cfg['Verzenden actief']))return null;
      const rs=rows_('Gasten'),i=rs.findIndex((r,n)=>n>0&&r[11]==='Te versturen'&&truth_(r[12]));
      if(i<1)return null;
      guestSheet_().getRange(i+1,12).setValue('In behandeling — controleer bij onderbreking');
      return {guest:rs[i].slice(),cfg};
    });
    if(!claim)break;
    let error=null;try{mail_(claim.guest,true,claim.cfg);}catch(e){error=e;}
    locked_(()=>{
      const g=findGuestAny_(claim.guest[4]);
      // A newer reservation has its own confirmation pending; do not overwrite it.
      if(g.r[11]!=='In behandeling — controleer bij onderbreking'||String(g.r[9])!==String(claim.guest[9]))return;
      const s=guestSheet_();
      s.getRange(g.row,12).setValue(error?(error.rateLimited?'Te versturen':'Fout — controleer voor opnieuw verzenden'):'Verstuurd '+new Date().toISOString());
      if(error&&!error.rateLimited)s.getRange(g.row,14).setValue(error.message);
    });
    if(error&&error.rateLimited)break;
  }
}

function doGet(e) {
  if(e&&e.parameter&&e.parameter.beheer==='1'){
    const t=HtmlService.createTemplateFromFile('Admin');t.session='';
    return t.evaluate().setTitle('Jamie · Beheer aanmelden').addMetaTag('viewport','width=device-width, initial-scale=1');
  }
  const t=HtmlService.createTemplateFromFile('Index');t.bootstrapJson=invitationBootstrapJson_(e&&e.parameter||{});
  return t.evaluate().setTitle('Jouw première · InTeam Producties').addMetaTag('viewport','width=device-width, initial-scale=1').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
// Resolve the physical order by headers; never store column positions in guest data.
function guestColumnMap_(headers) {
  const names=HEADERS_.concat('Categorie',...(['Lijststatus','Opmerking'].every(n=>headers.includes(n))?['Lijststatus','Opmerking']:[]),...(headers.includes('Betalende extra tickets')?['Betalende extra tickets']:[])),map=names.map((name,i)=>{
    const matches=headers.map((h,n)=>String(h).trim()===name?n:-1).filter(n=>n>=0);
    if(matches.length>1)throw new Error('Dubbele kolom in Gasten: '+name+'.');
    if(matches.length)return matches[0];
    if(i>=14&&!String(headers[i]||'').trim())return i; // Existing sheets before the name/category extension.
    throw new Error('Kolom '+name+' ontbreekt in Gasten. Herstel de kolomnaam.');
  });
  if(new Set(map).size!==names.length)throw new Error('De kolomindeling van Gasten is ongeldig.');
  return map;
}
function canonicalGuestRows_(rows) {
  if(!rows.length)return [];
  const map=guestColumnMap_(rows[0]);return rows.map(row=>map.map(i=>row[i]??''));
}
function guestSheet_() {
  const sheet=book_().getSheetByName('Gasten'),raw=sheet.getDataRange().getValues(),map=guestColumnMap_(raw[0]||[]);
  return {
    getDataRange:()=>({getValues:()=>raw.map(row=>map.map(i=>row[i]??''))}),
    getLastRow:()=>sheet.getLastRow(),getMaxRows:()=>sheet.getMaxRows(),getMaxColumns:()=>sheet.getMaxColumns(),
    insertRowsAfter:(...args)=>sheet.insertRowsAfter(...args),insertColumnsAfter:(...args)=>sheet.insertColumnsAfter(...args),
    getRange:(row,column,rows=1,columns=1)=>{
      if(!Number.isInteger(column)||column<1||column+columns-1>map.length)throw new Error('Ongeldig gastenbereik.');
      const physical=map.slice(column-1,column-1+columns),order=physical.map((col,i)=>({col,i})).sort((a,b)=>a.col-b.col);
      const range={
        getValue:()=>sheet.getRange(row,physical[0]+1).getValue(),
        setValue:value=>{range.setValues(Array.from({length:rows},()=>Array(columns).fill(value)));return range;},
        setValues:values=>{
          if(values.length!==rows||values.some(r=>r.length!==columns))throw new Error('Ongeldige gastengegevens.');
          for(let start=0;start<order.length;){let end=start+1;while(end<order.length&&order[end].col===order[end-1].col+1)end++;
            const group=order.slice(start,end);sheet.getRange(row,group[0].col+1,rows,group.length).setValues(values.map(r=>group.map(x=>r[x.i])));start=end;
          }
          return range;
        }
      };return range;
    }
  };
}

// Resolve the guest once during the page request, without a second browser RPC.
function invitationBootstrapJson_(params){
 const token=String(params.uitnodiging||'');if(!token)return 'null';
 const nonce=/^[a-f0-9]{32}$/.test(params.frameNonce||'')?params.frameNonce:'';let payload;
 try{payload={token,nonce,invitation:getInvitation(token)};}catch(e){payload={nonce,error:String(e.message||'Je uitnodiging kan niet worden opgehaald.')};}
 return JSON.stringify(payload).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
}
