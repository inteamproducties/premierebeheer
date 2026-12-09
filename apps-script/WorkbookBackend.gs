/* One private working spreadsheet per event; the original sheet is the central index. */
let EVENT_BOOK_ID_='',EVENT_BOOK_CODE_='',EVENT_ADMIN_CONTEXT_=false,EVENT_CONTEXT_CODE_='';
function centralBook_(){return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SHEET_ID'));}
function currentWorkbookId_(){return EVENT_BOOK_ID_;}
let EVENT_INDEX_CACHE_=null;const EVENT_ROW_CACHE_=new Map();
function eventIndex_(refresh){if(refresh||!EVENT_INDEX_CACHE_)EVENT_INDEX_CACHE_=centralBook_().getSheetByName('Evenementen').getDataRange().getValues();return EVENT_INDEX_CACHE_;}
function withEventWorkbook_(code,fn){
 const before=[EVENT_BOOK_ID_,EVENT_BOOK_CODE_,EVENT_ADMIN_CONTEXT_,EVENT_CONTEXT_CODE_],row=code?eventIndex_().slice(1).find(r=>r[0]===code):null;
 if(code&&!row)throw new Error('Voorstelling niet gevonden.');
 EVENT_BOOK_ID_=row?String(row[12]||''):'';EVENT_BOOK_CODE_=EVENT_BOOK_ID_?String(code):'';EVENT_ADMIN_CONTEXT_=true;EVENT_CONTEXT_CODE_=String(code||'');
 try{return fn();}finally{[EVENT_BOOK_ID_,EVENT_BOOK_CODE_,EVENT_ADMIN_CONTEXT_,EVENT_CONTEXT_CODE_]=before;}
}
function eventRow_(code){if(EVENT_ROW_CACHE_.has(code))return EVENT_ROW_CACHE_.get(code);const row=eventIndex_().slice(1).find(r=>r[0]===code);if(!row)return null;if(!row[12])return row;const own=SpreadsheetApp.openById(String(row[12])).getSheetByName('Evenementen').getDataRange().getValues().slice(1).find(r=>r[0]===code);if(!own)throw new Error('De voorstelling ontbreekt in het eigen werkbestand.');EVENT_ROW_CACHE_.set(code,own);return own;}
function eventWorkbookUrl_(code){const row=eventIndex_().slice(1).find(r=>r[0]===code);return 'https://docs.google.com/spreadsheets/d/'+(row?.[12]||PropertiesService.getScriptProperties().getProperty('SHEET_ID'))+'/edit';}
function syncEventRow_(code){EVENT_ROW_CACHE_.delete(code);const index=eventIndex_(true),row=index.slice(1).find(r=>r[0]===code);if(!row?.[12])return;const sheet=SpreadsheetApp.openById(String(row[12])).getSheetByName('Evenementen');sheet.getRange(1,1,1,13).setValues([index[0].slice(0,13)]);sheet.getRange(2,1,1,13).setValues([Array.from({length:13},(_,i)=>row[i]??'')]);}
function provisionEventWorkbook_(code){
 const central=centralBook_(),index=eventIndex_(),i=index.findIndex((r,i)=>i>0&&r[0]===code);if(i<1)throw new Error('Voorstelling niet gevonden.');
 if(index[i][12])return {url:eventWorkbookUrl_(code),created:false};
 // Never hide existing data by redirecting a populated legacy event to an empty file.
 const centralGuests=canonicalGuestRows_(central.getSheetByName('Gasten').getDataRange().getValues()).slice(1);
 if(centralGuests.some(r=>r[2]===code))throw new Error('Deze voorstelling gebruikt het bestaande werkbestand met gastgegevens. Dat bestand blijft behouden.');
 for(const name of ['Pers','Plaatsing']){const sheet=central.getSheetByName(name);if(sheet&&sheet.getDataRange().getValues().slice(1).some(r=>(name==='Pers'?r[5]:r[0])===code))throw new Error('Deze voorstelling heeft al gegevens in het bestaande werkbestand.');}
 // Jamie remains in its existing workbook. Other events get their own empty data tabs.
 const ev=event_(code),ss=SpreadsheetApp.create('InTeam · '+ev.title+' · '+ev.name),names=['Gasten','Bevestigde gasten','Pers','Plaatsing','Categorieën','Evenementen','Instellingen','Mailwachtrij','Logboek'];
 ss.setSpreadsheetLocale('nl_NL');ss.setSpreadsheetTimeZone('Europe/Brussels');
 for(const name of names){const source=central.getSheetByName(name);if(!source)continue;const dest=source.copyTo(ss).setName(name);
  if(!['Categorieën','Instellingen'].includes(name)&&dest.getMaxRows()>1)dest.getRange(2,1,dest.getMaxRows()-1,dest.getMaxColumns()).clearContent();
  if(name==='Gasten'){const header=dest.getRange(1,1,1,dest.getLastColumn()).getValues()[0],column=header.indexOf('Evenement')+1;if(column>0)dest.getRange(2,column,dest.getMaxRows()-1,1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList([code],true).setAllowInvalid(false).build());dest.getRange(1,1).setNote('Voeg gasten hier toe. Gebruik de kolommen Voornaam, Achternaam, E-mail en Max plaatsen. De tool maakt persoonlijke links aan bij het laden. Toevoegen verstuurt geen mails.');}
  if(name==='Bevestigde gasten'){dest.getRange(2,1).setNote('Automatisch bijgewerkt vanuit het premièrebeheer en de periodieke verwerking. Bewerk Gasten voor de invoer.');}
 }
 const blank=ss.getSheets().find(s=>!names.includes(s.getName()));if(blank)ss.deleteSheet(blank);
 const settings=ss.getSheetByName('Instellingen'),settingsRows=settings.getDataRange().getValues();for(let n=1;n<settingsRows.length;n++)if(settingsRows[n][0]==='Verzenden actief')settings.getRange(n+1,2).setValue(false);
 // Register only after the copied guest, press, placement and queue data have been cleared.
 central.getSheetByName('Evenementen').getRange(1,13).setValue('Werkbestand ID');central.getSheetByName('Evenementen').getRange(i+1,13).setValue(ss.getId());syncEventRow_(code);
 return {url:ss.getUrl(),created:true};
}
function prepareWorkbookGuests_(){
 if(!EVENT_BOOK_ID_)return;
 const sheet=guestSheet_(),rows=rows_('Gasten'),base=baseUrl_(config_());
 for(let i=1;i<rows.length;i++){const r=rows[i];if(!r[0]&&!r[1]&&!r[14]&&!r[15])continue;
  if(!r[0])r[0]=guestNames_(r).name;if(!r[2])r[2]=EVENT_BOOK_CODE_;if(!r[3])r[3]=2;if(r[12]==='')r[12]=!isReserve_(r)&&!guestIssues_(r).length;
  if(r[4])continue;
  try{validateGuest_(r);r[4]=Utilities.getUuid()+Utilities.getUuid();r[5]=base+'?uitnodiging='+r[4];r[13]='Link gereed';sheet.getRange(i+1,1,1,17).setValues([r.slice(0,17)]);}catch(e){sheet.getRange(i+1,14).setValue(e.message);}
 }
}
function updateWorkbookOverview_(){if(!EVENT_BOOK_ID_)return;const sheet=book_().getSheetByName('Bevestigde gasten');if(!sheet)return;const data=BEVESTIGDEGASTEN(rows_('Gasten'),book_().getSheetByName('Evenementen').getDataRange().getValues().slice(1),rows_('Plaatsing').slice(1),rows_('Categorieën').slice(1));if(sheet.getLastRow()>1)sheet.getRange(2,1,sheet.getLastRow()-1,10).clearContent();sheet.getRange(2,1,data.length,10).setValues(data);}
function findGuestAcrossWorkbooks_(token){
 if(EVENT_ADMIN_CONTEXT_)return findGuestInBook_(token);
 const before=[EVENT_BOOK_ID_,EVENT_BOOK_CODE_];
 try{return findGuestInBook_(token);}catch(e){
  if(typeof token!=='string'||!/^[a-f0-9-]{72}$/.test(token))throw e;
  for(const row of [['',...Array(11).fill(''),''],...eventIndex_().slice(1).filter(r=>r[12])]){if(String(row[12]||'')===before[0])continue;EVENT_BOOK_ID_=String(row[12]);EVENT_BOOK_CODE_=String(row[0]);try{return findGuestInBook_(token);}catch(ignored){}}
  [EVENT_BOOK_ID_,EVENT_BOOK_CODE_]=before;throw e;
 }
}
function processAllWorkbooks_(){const codes=['',...eventIndex_().slice(1).filter(r=>r[12]).map(r=>String(r[0]))];for(const code of codes)withEventWorkbook_(code,()=>{prepareWorkbookGuests_();processCurrentMailQueue_();updateWorkbookOverview_();});}
