/**
 * Actueel, intern overzicht van bevestigde gasten en hun plaatsing.
 * Alleen de meegegeven celwaarden worden gelezen; geen mails of externe verzoeken.
 * @customfunction
 */
function BEVESTIGDEGASTEN(gasten,evenementen,plaatsing,categorieen) {
  if(gasten?.[0]?.includes('Naam')&&gasten[0].includes('E-mail'))gasten=canonicalGuestRows_(gasten).slice(1);
  const layouts=new Map();
  const events=new Map((evenementen||[]).filter(r=>r[0]).map(r=>[String(r[0]),r])),priority=new Map((categorieen||[]).filter(r=>r[0]).map(r=>[String(r[0]),Number(r[1])||0])),states=new Map();
  for(const row of plaatsing||[]){
    if(!row[0])continue;
    if(states.has(String(row[0])))throw new Error('Dubbele plaatsing voor '+row[0]+'. Controleer het tabblad Plaatsing.');
    let state;try{const raw=JSON.parse(row.slice(1,5).join('')),engine=createSeatingEngine_(raw.layout);state=engine.validate(raw);layouts.set(String(row[0]),engine.layout);}catch(e){throw new Error('Controleer de opgeslagen plaatsing voor '+row[0]+'.');}
    states.set(String(row[0]),state);
  }
  const confirmed=(gasten||[]).filter(r=>r[6]==='Ja'&&String(r[17]||'').trim().toLowerCase()!=='reserve'&&(r[0]||r[1])).map(r=>{
    const event=events.get(String(r[2]))||[],names=guestNames_(r),count=Number(r[7])||0,owner='g:'+String(r[4]),state=states.get(String(r[2]));
    const seats=state?layouts.get(String(r[2])).seats.filter(s=>state.seats[s.id]===owner):[];
    const status=seats.length>count?'Controleer: te veel toegewezen':seats.length===count&&count>0?'Volledig geplaatst':'Nog '+Math.max(0,count-seats.length)+' te plaatsen';
    return [names.firstName,names.lastName,String(r[1]||''),String(event[8]||event[1]||r[2]),String(event[1]||r[2]),count,String(r[16]||''),seats.map(s=>s.label).join(', '),seats.length,status];
  });
  confirmed.sort((a,b)=>(priority.get(b[6])||0)-(priority.get(a[6])||0)||a[1].localeCompare(b[1],'nl')||a[0].localeCompare(b[0],'nl'));
  return confirmed.length?confirmed:[Array(10).fill('')];
}
