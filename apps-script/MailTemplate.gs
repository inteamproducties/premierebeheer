/* Eén veilige renderer voor servermails en het visuele voorbeeld. Geen vrije HTML. */
function createMailEngine_() {
  const types=['uitnodiging','herinnering','bevestiging','afmelding'];
  const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function defaults(type) {
    const heading={uitnodiging:'Jij bent uitgenodigd',herinnering:'Mogen we jou verwelkomen?',bevestiging:'Je bent erbij!',afmelding:'Je afmelding is ontvangen'}[type];
    const body={uitnodiging:'We nodigen je van harte uit voor de feestelijke première van **{voorstelling}**.\n\nJe uitnodiging is geldig voor maximaal {maxplaatsen} personen, inclusief jezelf.',herinnering:'We verwelkomen je graag op de première van **{voorstelling}**. Laat je ons nog weten of je erbij bent?\n\nJe uitnodiging is geldig voor maximaal {maxplaatsen} personen.',bevestiging:'We bevestigen je reservatie voor **{aantal} personen** voor {voorstelling}.\n\nWe kijken ernaar uit je te verwelkomen!',afmelding:'Bedankt om ons te laten weten dat je niet aanwezig kunt zijn bij {voorstelling}.\n\nHopelijk zien we je bij een volgende productie.'}[type];
    return {subject:heading+' · {voorstelling}',heading,body,button:'Bekijk je persoonlijke uitnodiging',footer:'Deze link is persoonlijk. Bewaar hem om je antwoord te bekijken of te wijzigen.'};
  }
  function text(value,fallback,max,label) {const s=value==null?fallback:String(value);if(s.length>max||s.includes('\u0000'))throw Error(label+' is te lang of ongeldig.');return s;}
  function normalize(input) {
    input=input||{};const out={};
    out.startTime=String(input.startTime||'');if(out.startTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(out.startTime))throw Error('Kies een geldig aanvangsuur.');
    out.durationMinutes=input.durationMinutes==null||input.durationMinutes===''?'':Number(input.durationMinutes);if(out.durationMinutes!==''&&(!Number.isInteger(out.durationMinutes)||out.durationMinutes<1||out.durationMinutes>600))throw Error('Vul een speelduur van 1 tot 600 minuten in, zonder pauze.');
    for(const [key,fallback] of Object.entries({background:'#10354c',accent:'#68c9c4',textColor:'#f4f7fb'})){out[key]=String(input[key]??fallback);if(!/^#[a-f0-9]{6}$/i.test(out[key]))throw Error('Kies een geldige kleur.');}
    out.imageUrl=text(input.imageUrl,'',1500,'Afbeeldingsadres').trim();
    if(out.imageUrl&&!/^https:\/\/[^\s<>"'@]+$/i.test(out.imageUrl))throw Error('Gebruik voor de afbeelding een volledig HTTPS-adres zonder inloggegevens.');
    out.welcome=text(input.welcome,'We nodigen je van harte uit voor de feestelijke première van {voorstelling}. We beleven deze bijzondere avond graag samen met jou.',4000,'Welkomsttekst');
    out.templates={};for(const type of types){const source=input.templates?.[type]||{},base=defaults(type),t={};for(const [key,max] of Object.entries({subject:200,heading:180,body:12000,button:100,footer:2000})){t[key]=text(source[key],base[key],max,key);if(['subject','heading','button'].includes(key)&&/[\r\n]/.test(t[key]))throw Error('Onderwerp, titel en knoptekst moeten op één regel staan.');if(['subject','heading','body','button'].includes(key)&&!t[key].trim())throw Error('Vul onderwerp, titel, tekst en knoptekst in.');}out.templates[type]=t;}return out;
  }
  const expand=(s,vars)=>String(s).replace(/\{(naam|voornaam|achternaam|volledigenaam|voorstelling|premiere|datum|aanvang|einduur|speelduur|pauze|locatie|adres|aantal|maxplaatsen|link)\}/g,(all,key)=>String(vars[key]??''));
  function timing(input){const d=normalize(input);if(!d.startTime||!d.durationMinutes)return {aanvang:d.startTime,einduur:'',speelduur:d.durationMinutes,pauze:20};const [h,m]=d.startTime.split(':').map(Number),total=h*60+m+d.durationMinutes+20;return {aanvang:d.startTime,einduur:String(Math.floor(total/60)%24).padStart(2,'0')+':'+String(total%60).padStart(2,'0')+(total>=1440?' (volgende dag)':''),speelduur:d.durationMinutes,pauze:20};}
  function rich(s){return escape(s).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\*([^*\n]+)\*/g,'<em>$1</em>').split('\n\n').map(p=>'<p style="margin:0 0 18px">'+p.replace(/^[-•] /gm,'• ').replace(/\n/g,'<br>')+'</p>').join('');}
  function render(input,type,vars){
    if(!types.includes(type))throw Error('Onbekend mailtype.');const d=normalize(input),t=d.templates[type];vars=Object.assign({},vars,timing(d));
    const url=String(vars.link||'');if(!/^https:\/\/[^\s<>"']+$/.test(url))throw Error('Genereer eerst een geldige persoonlijke HTTPS-link.');
    const get=key=>expand(t[key],vars),subject=get('subject').replace(/[\r\n]/g,' ').slice(0,250);
    const image=d.imageUrl?'<img src="'+escape(d.imageUrl)+'" alt="'+escape(vars.voorstelling)+'" width="640" style="display:block;width:100%;height:auto;border:0" referrerpolicy="no-referrer">':'';
    const detailLines=[vars.premiere,vars.datum,vars.einduur?'Verwacht einde: '+vars.einduur+' uur (inclusief 20 minuten pauze)':'',vars.locatie,vars.adres].filter(Boolean),details=detailLines.map(escape).join('<br>');
    return {subject,body:'Hallo '+vars.naam+',\n\n'+get('body').replace(/\*\*/g,'').replace(/\*/g,'')+'\n\n'+detailLines.join('\n')+'\n\n'+get('button')+': '+url+'\n\n'+get('footer'),htmlBody:'<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"></head><body bgcolor="'+d.background+'" style="margin:0;background:'+d.background+';padding:24px 12px"><div style="max-width:640px;margin:auto;background:'+d.background+';color:'+d.textColor+';font:17px/1.65 Arial,sans-serif;border:1px solid #36566d;border-radius:22px;overflow:hidden;box-shadow:0 16px 48px #020e1e35">'+image+'<div style="padding:36px"><p style="font-size:12px;letter-spacing:3px;color:'+d.accent+'">INTEAM PRODUCTIES</p><h1 style="color:'+d.accent+';font-size:34px;line-height:1.15">'+escape(get('heading'))+'</h1><p>Hallo '+escape(vars.naam)+',</p>'+rich(get('body'))+'<p style="border-top:1px solid '+d.accent+';padding-top:20px">'+details+'</p><p><a href="'+escape(url)+'" style="display:inline-block;background:'+d.accent+';color:'+d.background+';padding:15px 23px;text-decoration:none;font-weight:bold;border-radius:12px">'+escape(get('button'))+'</a></p><p style="font-size:13px">'+escape(get('footer')).replace(/\n/g,'<br>')+'</p></div></div></body></html>'};
  }
  return {types,defaults,normalize,expand,render,timing};
}
