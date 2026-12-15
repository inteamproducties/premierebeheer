/* Privébeheer: iedere beheeractie vereist een geldige account- of Google-sessie. */
const QUEUE_HEADERS_=['ID','Type','Gast sleutel','Status','Aangemaakt','Verstuurd','Fout'];
function openAdmin_() {
  const email=Session.getActiveUser().getEmail();
  if(!email) throw new Error('Open het beheer vanuit de privé-Google Sheet met je aangemelde InTeam-account.');
  const session=Utilities.getUuid()+Utilities.getUuid();
  CacheService.getScriptCache().put('admin:'+session,JSON.stringify({email,expires:Date.now()+3600000}),3600);
  const t=HtmlService.createTemplateFromFile('Admin');t.session=session;
  SpreadsheetApp.getUi().showModelessDialog(t.evaluate().setWidth(1200).setHeight(800),'InTeam · premièrebeheer');
}
function requireAdmin_(session) {
  if(typeof session!=='string'||!/^[a-f0-9-]{72}$/.test(session)) throw new Error('Geen toegang tot het beheer.');
  const account=accountSession_(session);if(account)return account;
  const saved=CacheService.getScriptCache().get('admin:'+session),email=Session.getActiveUser().getEmail();
  if(!saved||!email) throw new Error('Je beheersessie is verlopen. Open het beheer opnieuw vanuit de Sheet.');
  const auth=JSON.parse(saved);if(auth.email!==email||auth.expires<Date.now()) throw new Error('Geen toegang tot deze beheersessie.');
  return email;
}
function adminApi(session,action,payload){requireAdmin_(session);if(payload?.event&&payload?._event&&payload.event!==payload._event)throw new Error('De actie hoort bij een andere voorstelling.');return typeof withEventWorkbook_==='function'?withEventWorkbook_(String(payload?._event||''),()=>adminApiInBook_(session,action,payload)):adminApiInBook_(session,action,payload);}
function adminApiInBook_(session,action,payload) {
  const email=requireAdmin_(session);payload=payload||{};
  if(action==='mailWaveStatus')return mailWaveStatus_();
  if(action==='seatingGet')return locked_(()=>seatingGet_(payload));
  if(action==='seatingSave')return locked_(()=>seatingSave_(payload,email));
  if(action==='snapshot') return locked_(()=>{ensureGuestNames_();ensureGuestCategoryColumn_();ensureGuestPreparationColumns_();ensurePaidTicketsColumn_();if(typeof prepareWorkbookGuests_==='function'){prepareWorkbookGuests_();updateWorkbookOverview_();}return snapshot_();});
  if(action==='preview') {const g=findGuest_(payload.key);return mailOptions_(g.r,false,config_(),payload.type==='herinnering',payload.type==='praktisch'?'praktisch':undefined);}
  if(action==='process') {processMailQueue_();return snapshot_();}
  return locked_(()=>{
    let result;
    switch(action) {
      case 'workbook': result=provisionEventWorkbook_(payload.code);break;
      case 'pressQuota': result=savePressQuota_(payload);break;
      case 'pressSave': result=savePress_(payload);break;
      case 'pressDelete': result=deletePress_(payload.id);break;
      case 'categories': result=saveCategoryPriorities_(payload.categories);break;
      case 'guestCategory': result=setGuestCategories_(payload.keys,payload.category);break;
      case 'guestList': result=setGuestList_(payload.keys,payload.listStatus);break;
      case 'add': result=addGuests_([payload]);break;
      case 'update': result=updateGuest_(payload);break;
      case 'manualConfirm': result=manualConfirmGuest_(payload);break;
      case 'import': result=importGuests_(payload.text);break;
      case 'queue': result=queueGuests_(payload.keys,payload.type);break;
      case 'cancel': result=cancelJobs_(payload.ids);break;
      case 'active': result=setActive_(payload.key,payload.active);break;
      case 'settings': result=saveSettings_(payload);break;
      case 'event': result=saveEvent_(payload);break;
      case 'mailDesign': result=saveMailDesign_(payload);break;
      default:throw new Error('Onbekende beheeractie.');
    }
    book_().getSheetByName('Logboek').appendRow([new Date(),email,action,JSON.stringify(result)]);
    if(typeof updateWorkbookOverview_==='function')updateWorkbookOverview_();
    return {result,snapshot:snapshot_()};
  });
}
function snapshot_() {
  const cfg=config_(),mailer=mailStatus_(),rs=rows_('Gasten').slice(1).filter(r=>r[0]||r[1]);
  const guests=rs.map(r=>({...guestNames_(r),category:String(r[16]||''),listStatus:isReserve_(r)?'Reserve':'Genodigde',notes:String(r[18]||''),paidTickets:paidTickets_(r),issues:guestIssues_(r),email:String(r[1]),event:String(r[2]),max:Number(r[3]),key:String(r[4]),link:String(r[5]),status:String(r[6]),count:Number(r[7])||0,companions:String(r[8]),updated:r[9]?String(r[9]):'',invited:r[10]?String(r[10]):'',confirmation:String(r[11]),active:truth_(r[12]),delivery:String(r[13])}));
  const events=rows_('Evenementen').slice(1).filter(r=>r[0]).map(r=>({...event_(r[0]),workbookUrl:typeof eventWorkbookUrl_==='function'?eventWorkbookUrl_(r[0]):'',hasWorkbook:!!r[12]}));
  const queue=rows_('Mailwachtrij').slice(1).filter(r=>r[0]).map(r=>({id:r[0],type:r[1],key:r[2],status:r[3],created:String(r[4]),sent:r[5]?String(r[5]):'',error:String(r[6]||'')}));
  return {categories:guestCategories_(),guests,press:pressEntries_(),events,queue,settings:{url:String(cfg['Publieke URL']||''),name:String(cfg.Afzendernaam||''),replyTo:String(cfg.Antwoordadres||''),sending:truth_(cfg['Verzenden actief'])},quota:mailer.remaining,mailer,mailWave:mailWaveStatus_()};
}
function textCell_(v) {const s=String(v??'').trim();return /^[=+@\-]/.test(s)?"'"+s:s;}
function inputGuestNames_(input) {
  // Accept the old single-name API while an already-open browser updates.
  const legacy=input.firstName===undefined&&input.lastName===undefined;
  const names=legacy?guestNames_([input.name]):{firstName:String(input.firstName||'').trim(),lastName:String(input.lastName||'').trim()};
  if(!names.firstName||(!legacy&&!names.lastName&&!input.allowIncomplete))throw new Error('Vul voornaam en achternaam in.');
  if(names.firstName.length>100||names.lastName.length>150||/[\r\n\x00]/.test(names.firstName+names.lastName)||[names.firstName,names.lastName].some(n=>/^[=+@\-]/.test(n)))throw new Error('Controleer de voornaam en achternaam (maximaal 100 en 150 tekens).');
  return {...names,name:[names.firstName,names.lastName].filter(Boolean).join(' ')};
}
function newGuest_(input,base) {
  const names=inputGuestNames_(input),email=String(input.email||'').trim().toLowerCase(),event=String(input.event||'').trim(),max=Number(input.max);
  if(String(input.notes||'').length>4000)throw new Error('Gebruik maximaal 4000 tekens voor opmerkingen.');
  if(email.length>254) throw new Error('E-mailadres is te lang.');
  const r=[names.name,email,event,max,'','','',0,'','','','',true,'Link gereed',names.firstName,names.lastName,validateCategory_(input.category||'')];
  r.push(input.listStatus==='Reserve'?'Reserve':'Genodigde',textCell_(input.notes||''),Number(input.paidTickets||0));paidTickets_(r);
  const check=r.slice();check[17]='Genodigde';if(input.allowIncomplete||input.firstName===undefined){check[1]=check[1]||'controle@example.com';check[15]=check[15]||'Controle nodig';if(guestIssues_(check).length)check[1]='controle@example.com';}validateGuest_(check);
  const issues=guestIssues_(r);r[12]=!isReserve_(r)&&!issues.length;r[13]=issues.length?'Controle nodig: '+issues.join('; '):isReserve_(r)?'Reserve — geen verzending':'Link gereed';
  r[4]=Utilities.getUuid()+Utilities.getUuid();r[5]=base+'?uitnodiging='+r[4];return r;
}
function addGuests_(inputs) {
  if(!Array.isArray(inputs)||inputs.length<1||inputs.length>500) throw new Error('Voeg 1 tot 500 gasten tegelijk toe.');
  const base=baseUrl_(config_()),existing=new Set(rows_('Gasten').slice(1).map(r=>String(r[1]).trim().toLowerCase()+'|'+r[2]));
  const prepared=inputs.map((input,i)=>{try {const r=newGuest_(input,base),id=r[1]+'|'+r[2];if(existing.has(id)) throw new Error('E-mailadres bestaat al voor dit evenement.');existing.add(id);return r;}catch(e){throw new Error('Rij '+(i+1)+': '+e.message);}});
  const sheet=guestSheet_();ensureGuestNames_();ensureGuestCategoryColumn_();ensureGuestPreparationColumns_();ensurePaidTicketsColumn_();appendRows_(guestSheet_(),prepared,20);
  return {added:prepared.length};
}
function importGuests_(text) {
  if(typeof text!=='string'||text.length>200000) throw new Error('Importeer maximaal 500 rijen.');
  const clean=text.replace(/^\uFEFF/,'').trim();if(!clean) throw new Error('Plak eerst de gastenlijst.');
  const first=clean.split(/\r?\n/)[0],sep=first.includes('\t')?'\t':first.includes(';')?';':',';
  const parsed=Utilities.parseCsv(clean,sep).filter(r=>r.some(c=>String(c).trim()));
  if(parsed[0]&&['naam','voornaam'].includes(String(parsed[0][0]).trim().toLowerCase())) parsed.shift();
  return addGuests_(parsed.map(r=>{if(r.length===4)return {name:r[0],email:r[1],event:r[2],max:r[3]};if(r.length<5||r.length>9) throw new Error('Gebruik vijf kolommen, eventueel gevolgd door Categorie.');return {firstName:r[0],lastName:r[1],email:r[2],event:r[3],max:r[4],category:r[5]||'',listStatus:r[6]||'Genodigde',notes:r[7]||'',paidTickets:r[8]||0,allowIncomplete:true};}));
}
function queueGuests_(keys,type) {
  if(!['uitnodiging','herinnering','praktisch'].includes(type)) throw new Error('Onbekend mailtype.');
  if(!Array.isArray(keys)||keys.length<1||keys.length>500) throw new Error('Selecteer 1 tot 500 gasten.');
  const jobs=rows_('Mailwachtrij').slice(1),prepared=[],skipped=[];const now=new Date();
  for(const key of [...new Set(keys)]) {
    try {
      const g=findGuest_(key),r=g.r,ev=event_(r[2]);validateGuest_(r);
      if(type==='praktisch'){if(r[6]!=='Ja')throw new Error('Praktische info is alleen voor bevestigde aanwezigen');if(jobs.some(j=>j[2]===key&&j[1]===type&&j[3]==='Verstuurd'))throw new Error('Praktische info is al verstuurd');}else{if(view_(r,ev).closed)throw new Error('Reservaties gesloten');if(r[6])throw new Error('Gast heeft al geantwoord');}
      if(type==='uitnodiging'&&r[10]) throw new Error('Uitnodiging al verstuurd of in behandeling');
      if(type==='herinnering'&&!(r[10] instanceof Date)) throw new Error('Nog geen bevestigde uitnodigingsverzending');
      if(jobs.some(j=>j[2]===key&&['Wachtend','In behandeling'].includes(j[3]))) throw new Error('Er staat al een mail klaar');
      if(type==='herinnering'&&jobs.some(j=>j[2]===key&&j[1]===type&&j[3]==='Verstuurd'&&now-new Date(j[5])<48*3600000)) throw new Error('Minder dan 48 uur sinds de vorige herinnering');
      prepared.push([Utilities.getUuid(),type,key,'Wachtend',now,'','']);
    } catch(e) {skipped.push({key,reason:e.message});}
  }
  if(prepared.length){const s=book_().getSheetByName('Mailwachtrij');appendRows_(s,prepared,7);}
  return {added:prepared.length,skipped};
}
function cancelJobs_(ids) {
  if(!Array.isArray(ids)||ids.length>500) throw new Error('Ongeldige selectie.');
  const s=book_().getSheetByName('Mailwachtrij'),rs=rows_('Mailwachtrij');let cancelled=0;
  rs.forEach((r,i)=>{if(i>0&&ids.includes(r[0])&&r[3]==='Wachtend'){s.getRange(i+1,4).setValue('Geannuleerd');cancelled++;}});return {cancelled};
}
function setActive_(key,active) {const g=findGuestAny_(key);if(active===true){validateGuest_(g.r);}guestSheet_().getRange(g.row,13).setValue(active===true);return {active:active===true};}
function findGuestAny_(key) {if(typeof key!=='string'||!/^[a-f0-9-]{72}$/.test(key)) throw new Error('Ongeldige gast.');const rs=rows_('Gasten'),i=rs.findIndex((r,i)=>i>0&&r[4]===key);if(i<1)throw new Error('Gast niet gevonden.');return {r:rs[i],row:i+1};}
function saveSettings_(p) {
  if(p.url) baseUrl_({'Publieke URL':p.url});
  if(p.replyTo&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.replyTo)) throw new Error('Ongeldig antwoordadres.');
  if(!String(p.name||'').trim()||String(p.name).length>100) throw new Error('Vul de afzendernaam in.');
  const values={'Publieke URL':String(p.url||''),'Afzendernaam':p.name,'Antwoordadres':String(p.replyTo||''),'Verzenden actief':p.sending===true};
  if(p.sending===true&&!mailStatus_().ready) throw new Error('Koppel eerst de one.com-verzendservice voordat je verzending inschakelt.');
  const rs=rows_('Instellingen'),s=book_().getSheetByName('Instellingen');rs.forEach((r,i)=>{if(Object.prototype.hasOwnProperty.call(values,r[0]))s.getRange(i+1,2).setValue(typeof values[r[0]]==='string'?textCell_(values[r[0]]):values[r[0]]);});return {saved:true};
}
function saveEvent_(p) {
  const rs=rows_('Evenementen'),code=String(p.code||'').trim();
  if(!/^[a-z0-9][a-z0-9-]{0,59}$/.test(code))throw new Error('Gebruik voor de code kleine letters, cijfers en streepjes (maximaal 60 tekens).');
  const i=rs.findIndex((r,i)=>i>0&&r[0]===code);
  if(p.create===true&&i>=1)throw new Error('Deze code bestaat al. Kies een unieke code.');
  if(p.create!==true&&i<1)throw new Error('Voorstelling niet gevonden.');
  for(const key of ['name','title','date','venue'])if(!String(p[key]||'').trim()||String(p[key]).length>200)throw new Error('Vul voorstelling, première, datum/uur en locatie in (maximaal 200 tekens).');
  if(String(p.address||'').length>300)throw new Error('Het adres is te lang.');
  const capacity=Number(p.capacity),deadline=p.deadline?new Date(p.deadline):'';
  if(!Number.isInteger(capacity)||capacity<0)throw new Error('Capaciteit moet een positief geheel getal of 0 zijn.');
  if(deadline&&!Number.isFinite(deadline.getTime()))throw new Error('Ongeldige antwoorddeadline.');
  const pressQuota=p.pressQuota===undefined?(i>0?Number(rs[i][10])||0:0):Number(p.pressQuota);
  if(!Number.isSafeInteger(pressQuota)||pressQuota<0)throw new Error('Kies een positief geheel persquotum of 0.');
  const countUsed=()=>rows_('Gasten').slice(1).reduce((n,r)=>n+(r[2]===code&&r[6]==='Ja'&&!isReserve_(r)?Number(r[7])||0:0),0)+Math.max(pressQuota,pressContactSeats_(code));
  const used=i>0&&typeof withEventWorkbook_==='function'?withEventWorkbook_(code,countUsed):countUsed();
  if(capacity>0&&capacity<used)throw new Error('Capaciteit kan niet onder het reeds bevestigde aantal liggen.');
  const previous=i>0?(String(rs[i][11]||'')||(/arenberg/i.test(String(rs[i][3]))?'arenberg-jamie-2026-v1':'')):'';
  const seatingLayout=p.seatingLayout===undefined?previous:String(p.seatingLayout||'');
  if(seatingLayout&&!['arenberg-jamie-2026-v1','fakkel-rood-v1','fakkel-zwart-v1'].includes(seatingLayout))throw new Error('Kies een beschikbaar zaalplan.');
  if(i>0&&previous!==seatingLayout){const readPlacement=()=>{const sheet=book_().getSheetByName('Plaatsing');return sheet?sheet.getDataRange().getValues().slice(1).find(r=>r[0]===code):null;},stored=typeof withEventWorkbook_==='function'?withEventWorkbook_(code,readPlacement):readPlacement();if(stored){let state;try{state=JSON.parse(stored.slice(1,5).join(''));}catch(e){throw new Error('Controleer eerst de opgeslagen plaatsing.');}if(Object.keys(state.seats||{}).length)throw new Error('Verwijder eerst alle toewijzingen en premièreblokkeringen voordat je van zaalplan wisselt.');}}
  const row=[code,textCell_(p.name),textCell_(p.date),textCell_(p.venue),textCell_(p.address||''),deadline,capacity,p.open===true,textCell_(p.title)];
  const sheet=(typeof centralBook_==='function'?centralBook_():book_()).getSheetByName('Evenementen');
  if(i<1)appendRows_(sheet,[row.concat(JSON.stringify(createMailEngine_().normalize({})))],10);
  else sheet.getRange(i+1,1,1,9).setValues([row]);
  sheet.getRange(1,11).setValue('Persquotum');sheet.getRange(i<1?sheet.getLastRow():i+1,11).setValue(pressQuota);
  sheet.getRange(1,12).setValue('Zaalplan');sheet.getRange(i<1?sheet.getLastRow():i+1,12).setValue(seatingLayout);
  if(typeof syncEventRow_==='function'){syncEventRow_(code);if(p.create===true)provisionEventWorkbook_(code);}
  return {saved:true,code};
}
function saveMailDesign_(p) {
  const rs=rows_('Evenementen'),i=rs.findIndex((r,i)=>i>0&&r[0]===p.code);if(i<1)throw new Error('Voorstelling niet gevonden.');
  const design=createMailEngine_().normalize(p.design),raw=JSON.stringify(design);if(raw.length>45000)throw new Error('De gezamenlijke mailteksten zijn te lang. Gebruik maximaal 45.000 tekens.');
  (typeof centralBook_==='function'?centralBook_():book_()).getSheetByName('Evenementen').getRange(i+1,10).setValue(raw);if(typeof syncEventRow_==='function')syncEventRow_(p.code);return {saved:true};
}
function mailWaveStatus_(){
 let saved={};try{saved=JSON.parse(PropertiesService.getScriptProperties().getProperty('MAIL_AUTO_WAVE_V1')||'{}');}catch(e){}
 const lastStarted=Number(saved.lastStarted)||0,lastFinished=Number(saved.lastFinished)||0,now=Date.now();
 return {serverNow:now,lastStarted,lastFinished,nextExpected:lastStarted?lastStarted+600000:null,running:lastStarted>lastFinished&&now-lastStarted<360000,intervalSeconds:600,estimated:true};
}
function processMailQueue_(e){
 const automatic=!!e?.triggerUid,props=automatic?PropertiesService.getScriptProperties():null,started=Date.now();
 if(automatic)props.setProperty('MAIL_AUTO_WAVE_V1',JSON.stringify({lastStarted:started,lastFinished:0}));
 try{if(typeof sendWorkflowReminders_==='function')sendWorkflowReminders_();if(typeof processAllWorkbooks_==='function')return processAllWorkbooks_();return processCurrentMailQueue_();}
 finally{if(automatic)props.setProperty('MAIL_AUTO_WAVE_V1',JSON.stringify({lastStarted:started,lastFinished:Date.now()}));}
}
function processCurrentMailQueue_() {
  assertSender_();
  sendConfirmations_();
  if(!truth_(config_()['Verzenden actief'])||mailQuota_()<1)return;
  const start=Date.now();
  for(let processed=0;processed<15&&Date.now()-start<45000;processed++) {
    const claim=locked_(()=>{
      const cfg=config_();if(!truth_(cfg['Verzenden actief']))return null;
      const rs=rows_('Mailwachtrij'),s=book_().getSheetByName('Mailwachtrij');
      for(let i=1;i<rs.length;i++) {
        const job=rs[i];if(job[3]!=='Wachtend')continue;
        let g;
        try {
          g=findGuest_(job[2]);validateGuest_(g.r);const ev=event_(g.r[2]);
          if((job[1]==='praktisch'?g.r[6]!=='Ja':view_(g.r,ev).closed||!!g.r[6])||(job[1]==='uitnodiging'&&g.r[10])||(job[1]==='herinnering'&&!(g.r[10] instanceof Date))) {
            s.getRange(i+1,4).setValue('Overgeslagen');s.getRange(i+1,7).setValue('Uitnodiging of antwoord is gewijzigd.');continue;
          }
          if(!['uitnodiging','herinnering','praktisch'].includes(job[1]))throw new Error('Onbekend mailtype');
          s.getRange(i+1,4).setValue('In behandeling');
          if(job[1]==='uitnodiging')guestSheet_().getRange(g.row,11).setValue('In behandeling — controleer bij onderbreking');
          return {job:job.slice(),guest:g.r.slice(),cfg};
        }catch(e){s.getRange(i+1,4).setValue('Fout — controleer');s.getRange(i+1,7).setValue(e.message);}
      }
      return null;
    });
    if(!claim)break;
    let error=null;
    try{mail_(claim.guest,false,claim.cfg,claim.job[1]==='herinnering',claim.job[0],claim.job[1]);}catch(e){error=e;}
    locked_(()=>{
      const s=book_().getSheetByName('Mailwachtrij'),rs=rows_('Mailwachtrij'),i=rs.findIndex((r,n)=>n>0&&r[0]===claim.job[0]);
      if(i<1||rs[i][3]!=='In behandeling')throw new Error('De mailstatus is gewijzigd. Controleer de verzending voordat je opnieuw probeert.');
      const g=findGuestAny_(claim.job[2]),guests=guestSheet_();
      if(error){
        s.getRange(i+1,4).setValue(error.rateLimited?'Wachtend':'Fout — controleer');
        s.getRange(i+1,7).setValue(error.rateLimited?'Verzendlimiet bereikt; wacht op volgende verwerking.':error.message);
        if(error.rateLimited&&claim.job[1]==='uitnodiging')guests.getRange(g.row,11).setValue(claim.guest[10]||'');
      }else{
        const stamp=new Date();s.getRange(i+1,4,1,4).setValues([['Verstuurd',rs[i][4],stamp,'']]);
        if(claim.job[1]==='uitnodiging')guests.getRange(g.row,11).setValue(stamp);
        guests.getRange(g.row,14).setValue(claim.job[1]==='praktisch'?'Praktische info verstuurd aan maildienst':claim.job[1]==='herinnering'?'Herinnering verstuurd aan maildienst':'Uitnodiging verstuurd aan maildienst');
      }
    });
    if(error&&error.rateLimited)break;
  }
}

function assertSender_() { const expected=PropertiesService.getScriptProperties().getProperty('SENDER_EMAIL');if(!expected||Session.getEffectiveUser().getEmail()!==expected)throw new Error('Verzenden kan alleen vanuit het ingestelde InTeam-afzenderaccount.'); }

function updateGuest_(p) {
  const g=findGuestAny_(p.key),r=g.r;
  const names=inputGuestNames_(p),name=names.name,email=String(p.email||'').trim().toLowerCase(),max=Number(p.max);
  if(email.length>254) throw new Error('Controleer het e-mailadres.');
  const category=validateCategory_(p.category===undefined?(r[16]||''):p.category);
  const proposed=r.slice();proposed[0]=name;proposed[1]=email;proposed[3]=max;proposed[14]=names.firstName;proposed[15]=names.lastName;proposed[19]=p.paidTickets===undefined?Number(r[19]||0):Number(p.paidTickets);paidTickets_(proposed);const check=proposed.slice();check[17]='Genodigde';if(r.length<19&&p.firstName===undefined)check.length=18;validateGuest_(check);
  if(r[6]==='Ja'&&max<Number(r[7])) throw new Error('Het maximum mag niet lager zijn dan de bevestigde reservatie.');
  if(rows_('Gasten').slice(1).some((x,i)=>i+2!==g.row&&String(x[1]).trim().toLowerCase()===email&&x[2]===r[2])) throw new Error('E-mailadres bestaat al voor dit evenement.');
  if(r[1]!==email&&rows_('Mailwachtrij').slice(1).some(j=>j[2]===p.key&&['Wachtend','In behandeling'].includes(j[3]))) throw new Error('Annuleer eerst de wachtende mail voor deze gast voordat je het e-mailadres wijzigt.');
  ensureGuestNames_();ensurePaidTicketsColumn_();
  const sheet=guestSheet_();
  sheet.getRange(g.row,1,1,4).setValues([[name,email,r[2],max]]);
  sheet.getRange(g.row,15,1,2).setValues([[names.firstName,names.lastName]]);
  ensureGuestCategoryColumn_();sheet.getRange(g.row,17).setValue(category);
  if(r.length>=19){sheet.getRange(g.row,19).setValue(textCell_(p.notes===undefined?r[18]:p.notes));if(String(r[13]).startsWith('Controle nodig')){sheet.getRange(g.row,13).setValue(!isReserve_(r));sheet.getRange(g.row,14).setValue(isReserve_(r)?'Reserve — geen verzending':'Link gereed');}}
  sheet.getRange(g.row,20).setValue(proposed[19]);
  return {saved:true};
}

function appendRows_(sheet,records,width) {
  const start=sheet.getLastRow()+1,end=start+records.length-1;
  if(end>sheet.getMaxRows())sheet.insertRowsAfter(sheet.getMaxRows(),end-sheet.getMaxRows());
  sheet.getRange(start,1,records.length,width).setValues(records);
}

// Pers staat apart van Gasten en heeft geen uitnodigingssleutel of mailstatus.
function pressEntries_() {
  const sheet=book_().getSheetByName('Pers');if(!sheet)return [];
  return sheet.getDataRange().getValues().slice(1).filter(r=>r[0]).map(r=>({id:String(r[0]),firstName:String(r[1]),lastName:String(r[2]),outlet:String(r[3]),email:String(r[4]),event:String(r[5]),count:Number(r[6])||0,notes:String(r[7]||'')}));
}
function pressContactSeats_(event,exceptId) {return pressEntries_().filter(p=>p.event===event&&p.id!==exceptId).reduce((n,p)=>n+p.count,0);}
// Named press contacts consume the quota; only overflow reserves extra capacity.
function pressSeats_(event) {return Math.max(event_(event).pressQuota||0,pressContactSeats_(event));}
function savePressQuota_(p) {
  const quota=Number(p.quota),ev=event_(p.event);
  if(!Number.isSafeInteger(quota)||quota<0)throw new Error('Kies een positief geheel persquotum of 0.');
  const used=rows_('Gasten').slice(1).filter(r=>r[2]===ev.code&&r[6]==='Ja'&&!isReserve_(r)).reduce((n,r)=>n+(Number(r[7])||0),0)+Math.max(quota,pressContactSeats_(ev.code));
  if(ev.capacity>0&&used>ev.capacity)throw new Error('Het persquotum past niet binnen de capaciteit.');
  const sheet=(typeof centralBook_==='function'?centralBook_():book_()).getSheetByName('Evenementen'),i=rows_('Evenementen').findIndex((r,i)=>i>0&&r[0]===ev.code);
  sheet.getRange(1,11).setValue('Persquotum');sheet.getRange(i+1,11).setValue(quota);if(typeof syncEventRow_==='function')syncEventRow_(ev.code);
  return {saved:true};
}
function savePress_(p) {
  const names=inputGuestNames_(p),event=String(p.event||''),count=Number(p.count),email=String(p.email||'').trim().toLowerCase(),outlet=String(p.outlet||'').trim(),notes=String(p.notes||'').trim();
  if(!Number.isSafeInteger(count)||count<1)throw new Error('Kies een positief geheel aantal persplaatsen.');
  if(email&&(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))throw new Error('Controleer het e-mailadres.');
  if(outlet.length>200||notes.length>500)throw new Error('Gebruik maximaal 200 tekens voor het medium en 500 voor de opmerking.');
  const entries=pressEntries_(),old=p.id?entries.find(x=>x.id===p.id):null;
  if(p.id&&!old)throw new Error('Perscontact niet gevonden.');
  const ev=event_(event),used=rows_('Gasten').slice(1).filter(r=>r[2]===event&&r[6]==='Ja'&&!isReserve_(r)).reduce((n,r)=>n+(Number(r[7])||0),0);
  if(ev.capacity>0&&used+Math.max(ev.pressQuota||0,pressContactSeats_(event,p.id)+count)>ev.capacity)throw new Error('Er zijn onvoldoende plaatsen beschikbaar voor deze persreservatie.');
  const id=old?old.id:Utilities.getUuid();
  createSheet_(book_(),'Pers',[['ID','Voornaam','Achternaam','Medium','E-mail','Evenement','Plaatsen','Opmerking']]);
  const sheet=book_().getSheetByName('Pers'),rows=sheet.getDataRange().getValues(),index=rows.findIndex((r,i)=>i>0&&r[0]===id);
  const values=[id,names.firstName,names.lastName,outlet,email,event,count,notes].map(v=>typeof v==='string'?textCell_(v):v);
  sheet.getRange(index>0?index+1:sheet.getLastRow()+1,1,1,8).setValues([values]);return {saved:true,id};
}
function deletePress_(id) {
  const sheet=book_().getSheetByName('Pers');if(!sheet)throw new Error('Perscontact niet gevonden.');
  const index=sheet.getDataRange().getValues().findIndex((r,i)=>i>0&&r[0]===id);if(index<1)throw new Error('Perscontact niet gevonden.');
  sheet.deleteRow(index+1);return {deleted:true};
}

const GUEST_CATEGORY_DEFAULTS_={"bestuur": 100, "cast": 60, "productie": 60, "creative": 65, "orkest": 55, "crew": 55, "netwerk": 75, "politiek": 80, "pride": 50, "socials": 45, "sponsor": 90, "stichter": 100, "studio100": 70, "taxshelter": 90, "vrt": 70, "acteur": 50, "fotograaf": 40};
function guestCategories_(){
  const sheet=book_().getSheetByName('Categorieën'),saved=sheet?Object.fromEntries(sheet.getDataRange().getValues().slice(1).map(r=>[r[0],r[1]])):{};
  return Object.entries(GUEST_CATEGORY_DEFAULTS_).map(([name,value])=>({name,priority:Number.isSafeInteger(Number(saved[name]))&&Number(saved[name])>=0?Number(saved[name]):value}));
}
function validateCategory_(value){const category=String(value||'').trim().toLowerCase();if(category&&!Object.prototype.hasOwnProperty.call(GUEST_CATEGORY_DEFAULTS_,category))throw new Error('Onbekende gastcategorie.');return category;}
function ensureGuestCategoryColumn_(){const sheet=guestSheet_();if(sheet.getMaxColumns()<17)sheet.insertColumnsAfter(sheet.getMaxColumns(),17-sheet.getMaxColumns());if(rows_('Gasten')[0][16]!=='Categorie')sheet.getRange(1,17).setValue('Categorie');}
function saveCategoryPriorities_(categories){
  const names=Object.keys(GUEST_CATEGORY_DEFAULTS_);
  if(!Array.isArray(categories)||categories.length!==names.length||new Set(categories.map(c=>c.name)).size!==names.length)throw new Error('Geef elke categorie precies één waarde.');
  for(const c of categories)if(!names.includes(c.name)||!Number.isSafeInteger(c.priority)||c.priority<0)throw new Error('Gebruik voor iedere categorie een geheel getal van 0 of hoger.');
  createSheet_(book_(),'Categorieën',[['Categorie','Prioriteit']]);
  book_().getSheetByName('Categorieën').getRange(2,1,names.length,2).setValues(names.map(name=>[name,categories.find(c=>c.name===name).priority]));return {saved:true};
}
function setGuestCategories_(keys,category){
  category=validateCategory_(category);if(!Array.isArray(keys)||!keys.length||keys.length>500)throw new Error('Selecteer 1 tot 500 gasten.');
  const guests=[...new Set(keys)].map(key=>findGuestAny_(key));ensureGuestCategoryColumn_();const sheet=guestSheet_();for(const g of guests)sheet.getRange(g.row,17).setValue(category);return {updated:guests.length};
}

function ensureGuestPreparationColumns_(){
 const s=book_().getSheetByName('Gasten'),header=s.getDataRange().getValues()[0];
 let next=Math.max(17,header.length);
 for(const name of ['Lijststatus','Opmerking'])if(!header.includes(name)){if(next>=s.getMaxColumns())s.insertColumnsAfter(s.getMaxColumns(),1);s.getRange(1,++next).setValue(name);}
}
function setGuestList_(keys,status){
 if(!Array.isArray(keys)||!keys.length||keys.length>500||!['Reserve','Genodigde'].includes(status))throw new Error('Ongeldige lijstselectie.');
 ensureGuestPreparationColumns_();const guests=[...new Set(keys)].map(findGuestAny_),jobs=rows_('Mailwachtrij').slice(1);
 for(const g of guests)if(status==='Reserve'&&(g.r[6]||g.r[10]||jobs.some(j=>j[2]===g.r[4]&&['Wachtend','In behandeling'].includes(j[3]))))throw new Error('Een gast met antwoord of verzonden/klaargezette uitnodiging kan niet naar de reservelijst.');
 const sheet=guestSheet_();for(const g of guests){const issues=guestIssues_(g.r);sheet.getRange(g.row,18).setValue(status);sheet.getRange(g.row,13).setValue(status==='Genodigde'&&!issues.length);sheet.getRange(g.row,14).setValue(issues.length?'Controle nodig: '+issues.join('; '):status==='Reserve'?'Reserve — geen verzending':'Link gereed');}
 return {moved:guests.length,listStatus:status};
}

// Called only by authenticated adminApi under the shared ScriptLock.
function manualConfirmGuest_(p) {
  const g=findGuestAny_(p.key),r=g.r,ev=event_(r[2]),count=Number(p.count),companions=String(p.companions||'').trim();
  validateGuest_(r);
  if(isReserve_(r)||!truth_(r[12]))throw new Error('Activeer deze gast eerst op de genodigdenlijst.');
  if(view_(r,ev).closed)throw new Error('Open eerst de reservaties voor deze voorstelling, zodat de gast het antwoord nog kan aanpassen.');
  if(!Number.isInteger(count)||count<1||count>Number(r[3]))throw new Error('Kies een aantal binnen het maximum van deze gast.');
  if(companions.length>500)throw new Error('Gebruik maximaal 500 tekens voor je gezelschap.');
  if(!Number.isFinite(ev.capacity)||ev.capacity<0)throw new Error('De zaalcapaciteit is niet correct ingesteld.');
  const used=rows_('Gasten').slice(1).reduce((n,x,i)=>n+(i+2!==g.row&&x[2]===r[2]&&x[6]==='Ja'&&!isReserve_(x)?Number(x[7])||0:0),0);
  if(ev.capacity>0&&used+pressSeats_(r[2])+count>ev.capacity)throw new Error('Er zijn onvoldoende plaatsen beschikbaar.');
  if(count<Number(r[7])&&typeof seatingRecord_==='function'&&ev.seatingLayout){const assigned=Object.values(seatingRecord_(r[2]).seats).filter(v=>v==='g:'+r[4]).length;if(assigned>count)throw new Error('Verwijder eerst de overtollige stoeltoewijzingen in Plaatsing.');}
  const jobs=rows_('Mailwachtrij');
  if(jobs.slice(1).some(j=>j[2]===p.key&&(j[3]==='In behandeling'||String(j[3]).startsWith('Fout')))||/^(In behandeling|Fout)/.test(String(r[11])))throw new Error('Controleer eerst de onzekere mailverzending voor deze gast.');
  const changed=r[6]!=='Ja'||Number(r[7])!==count||String(r[8]||'')!==companions;
  if(!changed)return {confirmed:true,mailStatus:String(r[11]||'Geen nieuwe bevestigingsmail nodig')};
  const sheet=guestSheet_();
  r[6]='Ja';r[7]=count;r[8]=textCell_(companions);r[9]=new Date();r[11]='Te versturen';
  sheet.getRange(g.row,7,1,6).setValues([r.slice(6,12)]);
  jobs.forEach((j,i)=>{if(i>0&&j[2]===p.key&&j[3]==='Wachtend'&&['uitnodiging','herinnering'].includes(j[1]))book_().getSheetByName('Mailwachtrij').getRange(i+1,4).setValue('Geannuleerd');});
  const cfg=config_();
  if(truth_(cfg['Verzenden actief'])){
    try {
      assertSender_();if(mailQuota_()>0){
        sheet.getRange(g.row,12).setValue('In behandeling — controleer bij onderbreking');SpreadsheetApp.flush();
        try {mail_(r,true,cfg);r[11]='Verstuurd '+new Date().toISOString();}
        catch(e){r[11]=e.rateLimited?'Te versturen':'Fout — controleer voor opnieuw verzenden';sheet.getRange(g.row,14).setValue(String(e.message));}
        sheet.getRange(g.row,12).setValue(r[11]);
      }
    } catch(e){sheet.getRange(g.row,14).setValue('Bevestiging wacht: '+String(e.message));}
  }
  return {confirmed:true,mailStatus:r[11]};
}

function ensurePaidTicketsColumn_(){
 ensureGuestPreparationColumns_();
 const s=book_().getSheetByName('Gasten'),header=s.getDataRange().getValues()[0];
 if(header.includes('Betalende extra tickets'))return;
 const column=header.length+1;if(column>s.getMaxColumns())s.insertColumnsAfter(s.getMaxColumns(),1);
 s.getRange(1,column).setValue('Betalende extra tickets');
}
