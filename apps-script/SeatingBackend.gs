function seatingLayoutId_(ev){const id=ev.seatingLayout||(/arenberg/i.test(ev.venue||'')?'arenberg-jamie-2026-v1':'');if(!id)throw new Error('Kies eerst het zaalplan bij Voorstelling instellen.');return id;}
/* Alleen intern beheer; plaatsing raakt geen reservatie- of mailstatus aan. */
function seatingRecord_(event) {
  const ev=event_(event),engine=createSeatingEngine_(seatingLayoutId_(ev)),sheet=book_().getSheetByName('Plaatsing');
  if(!sheet)return engine.empty();
  const row=sheet.getDataRange().getValues().slice(1).find(r=>r[0]===event);
  if(!row)return engine.empty();
  let state;try{state=JSON.parse(row.slice(1,5).join(''));}catch(e){throw new Error('De opgeslagen plaatsing kon niet worden gelezen.');}
  if(state.layout!==engine.layout.id&&state.seats&&Object.keys(state.seats).length===0)return {...engine.empty(),revision:state.revision};
  return engine.validate(state);
}
function seatingPeople_(event) {
  const categories=guestCategories_();
  const guests=rows_('Gasten').slice(1).filter(r=>r[2]===event&&r[6]==='Ja'&&String(r[17]||'').trim().toLowerCase()!=='reserve'&&Number(r[7])>0).map(r=>({id:'g:'+r[4],name:guestNames_(r).name,count:Number(r[7]),category:String(r[16]||''),priority:categories.find(c=>c.name===r[16])?.priority||0,kind:'Gast'}));
  const press=pressEntries_().filter(p=>p.event===event).map(p=>({id:'p:'+p.id,name:p.firstName+' '+p.lastName,count:p.count,category:p.outlet,priority:0,kind:'Pers'}));
  return guests.concat(press).sort((a,b)=>b.priority-a.priority||a.name.localeCompare(b.name,'nl'));
}
function seatingGet_(p) {
  const event=String(p.event||'');return {event,state:seatingRecord_(event),people:seatingPeople_(event)};
}
function seatingSave_(p,email) {
  const event=String(p.event||''),engine=createSeatingEngine_(seatingLayoutId_(event_(event))),before=seatingRecord_(event),state=engine.apply(before,p,seatingPeople_(event));
  if(state.revision!==before.revision){
    const ss=book_();createSheet_(ss,'Plaatsing',[['Evenement','Plaatsing JSON 1','Plaatsing JSON 2','Plaatsing JSON 3','Plaatsing JSON 4','Bijgewerkt','Beheerder']]);
    const sheet=ss.getSheetByName('Plaatsing'),rs=sheet.getDataRange().getValues(),i=rs.findIndex((r,i)=>i>0&&r[0]===event);
    // One atomic row write; the caller holds the same ScriptLock as all admin mutations.
    const raw=JSON.stringify(state);if(raw.length>120000)throw new Error('De plaatsing is te groot.');
    sheet.getRange(i>0?i+1:sheet.getLastRow()+1,1,1,7).setValues([[event,...[0,1,2,3].map(n=>raw.slice(n*30000,(n+1)*30000)),new Date(),textCell_(email)]]);
    ss.getSheetByName('Logboek').appendRow([new Date(),email,'seatingSave',JSON.stringify({event,operation:p.operation,count:p.ids.length,revision:state.revision})]);
  }
  if(typeof updateWorkbookOverview_==='function')updateWorkbookOverview_();
  return {event,state,people:seatingPeople_(event)};
}
