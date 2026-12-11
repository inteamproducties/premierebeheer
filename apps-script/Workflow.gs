/* Internal production reminders. No guest queue is created by this workflow. */
function workflowReminderGroups_(workflow,now,completed){
 if(!workflow.remindersEnabled||!workflow.reminderEmail)return [];
 const enabled=Date.parse(workflow.reminderEnabledAt),groups={};if(!Number.isFinite(enabled))return [];
 for(const step of workflow.reminders||[]){const at=Date.parse(step.at),notify=at-86400000;if(!Number.isFinite(at)||notify<enabled||now<notify||now>=at||completed.includes(step.row))continue;const key=String(at);(groups[key]||(groups[key]={at,notify,steps:[]})).steps.push(step);}
 return Object.values(groups).sort((a,b)=>a.at-b.at);
}
function sendWorkflowReminders_(){
 const events=rows_('Evenementen').slice(1).filter(r=>r[0]&&r[9]);if(!events.some(r=>JSON.parse(r[9]).workflow?.remindersEnabled))return;
 assertSender_();locked_(()=>{const props=PropertiesService.getScriptProperties(),checklist=book_().getSheetByName('Draaiboek'),completed=checklist?checklist.getDataRange().getValues().flatMap((r,i)=>truth_(r[3])?[i+1]:[]):[];
 for(const row of events){const ev=event_(row[0]),wf=ev.design.workflow||{};for(const group of workflowReminderGroups_(wf,Date.now(),completed)){
 const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,book_().getId()+'|'+row[0]+'|'+group.at+'|'+wf.reminderEmail).map(x=>('0'+((x+256)%256).toString(16)).slice(-2)).join(''),key='workflowReminder:'+digest;if(props.getProperty(key))continue;
 const when=new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',dateStyle:'full',timeStyle:'short'}).format(new Date(group.at)),subject='Morgen: draaiboek '+ev.title+' · '+when,body='Hallo Matthias,\n\nOver ongeveer 24 uur staan deze acties voor '+ev.title+' gepland:\n\n'+group.steps.map(s=>'• '+s.label).join('\n\n')+'\n\nVolg de checklist en vink uitgevoerde acties af:\n'+book_().getUrl()+'#gid=895337273\n\nBeheer: https://inteamproducties.github.io/premierebeheer/beheer.html\n\nDeze interne herinnering zet geen gastmails klaar en wijzigt geen reservaties.\n\nInTeam Premièrebeheer';
 props.setProperty(key,JSON.stringify({status:'In behandeling',at:new Date().toISOString()}));
 try{const result=relayRequest_('POST','/send',{id:'workflow-'+digest,to:wf.reminderEmail,name:'InTeam Premièrebeheer',subject,body,htmlBody:'<html lang="nl"><body style="font:16px/1.6 Arial,sans-serif"><p>'+esc_(body).replace(/\n/g,'<br>')+'</p></body></html>'});if(result.accepted!==true)throw Error('Geen verzendbevestiging voor interne herinnering.');props.setProperty(key,JSON.stringify({status:'Verstuurd',at:new Date().toISOString()}));book_().getSheetByName('Logboek').appendRow([new Date(),'workflow','Herinnering verstuurd',subject]);}
 catch(e){if(e.rateLimited)props.deleteProperty(key);else props.setProperty(key,JSON.stringify({status:'Fout — controleer',message:String(e.message),at:new Date().toISOString()}));book_().getSheetByName('Logboek').appendRow([new Date(),'workflow','Herinnering niet bevestigd',String(e.message)]);}
 }}
 });
}
