function calendarEvent(input){
    const months=['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december'];
    const date=String(input.date||''),iso=date.match(/^(\d{4})-(\d{2})-(\d{2})(?:T|$)/),nl=date.toLowerCase().match(/\b(\d{1,2})\s+([a-z]+)\s+(\d{4})\b/);
    const parts=iso?[+iso[1],+iso[2],+iso[3]]:nl?[+nl[3],months.indexOf(nl[2])+1,+nl[1]]:null;
    const time=String(input.startTime||'').match(/^([01]\d|2[0-3]):([0-5]\d)$/);if(!parts||!parts[1]||!time)return null;
    const [y,m,d]=parts,day=new Date(Date.UTC(y,m-1,d));if(day.getUTCFullYear()!==y||day.getUTCMonth()!==m-1||day.getUTCDate()!==d)return null;
    const local=Date.UTC(y,m-1,d,+time[1],+time[2]);let start=local;
    const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Brussels',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    for(let i=0;i<3;i++){const p=Object.fromEntries(fmt.formatToParts(new Date(start)).map(p=>[p.type,p.value]));start+=local-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);}
    let minutes=Number(input.durationMinutes)>0?Number(input.durationMinutes)+20:0;
    if(!minutes){const end=String(input.endTime||'').match(/^(\d{2}):(\d{2})/);if(end){minutes=+end[1]*60+(+end[2])-(+time[1]*60+(+time[2]));if(minutes<=0)minutes+=1440;}}
    if(!minutes||minutes>1440)return null;
    const event={title:'Première · '+String(input.title||'InTeam Producties'),start:new Date(start).toISOString(),end:new Date(start+minutes*60000).toISOString(),location:String(input.location||''),details:String(input.details||'Het einduur is bij benadering, inclusief 20 minuten pauze.')};
    const query=o=>Object.entries(o).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&'),stamp=s=>s.replace(/[-:]/g,'').replace('.000','');
    return {...event,google:'https://calendar.google.com/calendar/render?'+query({action:'TEMPLATE',text:event.title,dates:stamp(event.start)+'/'+stamp(event.end),ctz:'Europe/Brussels',location:event.location,details:event.details}),outlook:'https://outlook.live.com/calendar/0/deeplink/compose?'+query({path:'/calendar/action/compose',rru:'addevent',subject:event.title,startdt:event.start,enddt:event.end,location:event.location,body:event.details}),ics:'https://inteamproducties.github.io/premierebeheer/agenda.html#'+query(event)};
  }

window.createCalendarEvent=calendarEvent;
