<?php
declare(strict_types=1);
require_once __DIR__.'/../mail-service/relay.php';
function check(bool $ok, string $message): void { if (!$ok) throw new RuntimeException($message); }
function rejects(callable $fn, int $status): void {try {$fn();} catch (RelayError $e) {check($e->status===$status,'Wrong HTTP status');return;}throw new RuntimeException('Request was accepted unexpectedly');}
$secret = str_repeat('test-secret-',4);
$count = 0;
$deliver = function($to,$subject,$body,$headers) use (&$count) {$count++;check($to==='gast@example.com','Recipient changed');check(str_contains($headers['From'],JamieRelay::SENDER),'Wrong From');check($headers['Reply-To']===JamieRelay::SENDER,'Wrong Reply-To');check(isset($headers['Date']) && abs(strtotime($headers['Date'])-time())<5,'Missing or invalid Date header');check(str_contains($body,'Content-Type: text/html'),'Missing HTML alternative');return true;};
$r = new JamieRelay($secret,'/tmp/jamie-tests/ledger.php',2,$deliver);
$p=['id'=>'message_1234567890','to'=>'gast@example.com','name'=>'InTeam Producties','subject'=>'Jij bent uitgenodigd · première','body'=>'Hallo Jan','htmlBody'=>'<p>Hallo Jan</p>'];
$stamp=(string)time();$body=json_encode($p);$sig=hash_hmac('sha256',"POST\n/send\n$stamp\n$body",$secret);
$r->authorize('POST','/send',$stamp,$sig,$body);
rejects(fn()=>$r->authorize('POST','/send',$stamp,$sig,$body.'x'),401);
rejects(fn()=>$r->authorize('GET','/status',$stamp,$sig,$body),401);
rejects(fn()=>$r->authorize('POST','/send',(string)(time()-600),$sig,$body),401);
check($r->status()['remaining']===2,'Initial budget');
check($r->send($p)['accepted']===true,'Send not accepted');
check($r->send($p)['duplicate']===true && $count===1,'Duplicate sent twice');
$changed=$p;$changed['subject']='Other';rejects(fn()=>$r->send($changed),409);
$bad=$p;$bad['to']='a@example.com,b@example.com';rejects(fn()=>$r->send($bad),400);
$bad=$p;$bad['subject']="Hello\r\nBcc: other@example.com";rejects(fn()=>$r->send($bad),400);
$bad=$p;$bad['from']='other@example.com';rejects(fn()=>$r->send($bad),400);
$bad=$p;$bad['htmlBody']=str_repeat('x',100001);rejects(fn()=>$r->send($bad),400);
$next=$p;$next['id']='message_2234567890';$r->send($next);$next['id']='message_3234567890';rejects(fn()=>$r->send($next),429);
$restarted=new JamieRelay($secret,'/tmp/jamie-tests/ledger.php',2,$deliver);check($restarted->send($p)['duplicate']===true && $count===2,'Restart resent a message');
$failCount=0;$failing=new JamieRelay($secret,'/tmp/jamie-tests/failure.php',10,function()use(&$failCount){$failCount++;throw new RuntimeException('Private SMTP info');});
rejects(fn()=>$failing->send($p),502);rejects(fn()=>$failing->send($p),409);check($failCount===1,'Uncertain message retried');
$ledger=file_get_contents('/tmp/jamie-tests/ledger.php');check(str_starts_with($ledger,'<?php exit; ?>'),'Ledger lacks PHP protection');check(!str_contains($ledger,'gast@example.com')&&!str_contains($ledger,'Hallo Jan')&&!str_contains($ledger,$secret),'Private message data in ledger');
echo "15 mailservicecontroles geslaagd; geen echte mails verstuurd.\n";
// Rate limits share the locked ledger and count pending/uncertain attempts as well.
$rateFile='/tmp/jamie-tests/rate.php';$now=time();$rows=[];
for($i=0;$i<30;$i++)$rows['seed_'.$i]=['digest'=>'fixture','state'=>$i%2?'accepted':'uncertain','created'=>$now];
file_put_contents($rateFile,"<?php exit; ?>\n".json_encode($rows));$rateCount=0;
$rate=new JamieRelay($secret,$rateFile,3600,function()use(&$rateCount){$rateCount++;return true;});
check($rate->status()['remaining']===0,'30/minute not enforced');rejects(fn()=>$rate->send($p),429);check($rateCount===0,'Throttled mail delivered');
$rows['seed_0']['created']=$now-61;file_put_contents($rateFile,"<?php exit; ?>\n".json_encode($rows));
check($rate->status()['remaining']===1,'Minute slot did not recover');check($rate->status()['limits']['hour']['used']===30,'Hour history lost');$rate->send($p);check($rateCount===1,'Recovered slot not sent');
$rows=[];for($i=0;$i<3600;$i++)$rows['hour_'.$i]=['digest'=>'fixture','state'=>'accepted','created'=>$now-120];
file_put_contents($rateFile,"<?php exit; ?>\n".json_encode($rows));check($rate->status()['remaining']===0,'Rolling hour ceiling not enforced');rejects(fn()=>$rate->send($p),429);
$rows['hour_0']['created']=$now-3601;file_put_contents($rateFile,"<?php exit; ?>\n".json_encode($rows));check($rate->status()['remaining']===1,'Hour slot did not recover');
echo "Minuut- en uurvensters gecontroleerd; geen echte mails verstuurd.\n";

// Pacing uses the persisted domain-service ledger across workers and restarts.
$fakeNow=2000000000.0;$sleeps=[];$attempts=[];
$clock=function()use(&$fakeNow){return $fakeNow;};$sleep=function(int $us)use(&$fakeNow,&$sleeps){$sleeps[]=$us;$fakeNow+=$us/1000000;};
$pacedFile='/tmp/jamie-tests/paced.php';$delivery=function()use(&$attempts,&$fakeNow){$attempts[]=$fakeNow;return true;};
$paced=new JamieRelay($secret,$pacedFile,1800,$delivery,null,$clock,$sleep);
for($i=0;$i<30;$i++){$p['id']='paced_message_'.str_pad((string)$i,8,'0',STR_PAD_LEFT);$paced->send($p);}
check(count($attempts)===30&&$attempts[29]-$attempts[0]>=58,'Thirty mails were not spread over the minute');
for($i=1;$i<count($attempts);$i++)check($attempts[$i]-$attempts[$i-1]>=2,'Messages burst within two seconds');
$p['id']='paced_message_overflow';rejects(fn()=>$paced->send($p),429);
$fakeNow+=2.0;$restart=new JamieRelay($secret,$pacedFile,1800,$delivery,null,$clock,$sleep);$restart->send($p);
check(count($attempts)===31&&$attempts[30]-$attempts[29]>=2,'Restart bypassed pacing');
$before=count($attempts);$restart->send($p);check(count($attempts)===$before,'Duplicate bypassed idempotency');
check($restart->status()['limits']['minute']['limit']===30&&$restart->status()['limits']['minute']['intervalSeconds']===2.0,'Pacing status wrong');
echo "Dertig mails gespreid, herstart en deduplicatie gecontroleerd met fictieve klok.\n";

// Calendar counters use accepted unique ledger entries, Brussels midnight and Monday.
$counterFile='/tmp/jamie-tests/counters.php';
foreach(['2026-12-15 12:00:00','2026-03-30 12:00:00','2026-10-26 12:00:00'] as $date){
    $zone=new DateTimeZone('Europe/Brussels');$clockDate=new DateTimeImmutable($date,$zone);
    $counterNow=(float)$clockDate->getTimestamp();$day=$clockDate->setTime(0,0);$week=$day->modify('-'.((int)$day->format('N')-1).' days');
    $seed=[
        'today'=>['state'=>'accepted','created'=>$day->getTimestamp()],
        'week'=>['state'=>'accepted','created'=>$week->getTimestamp()],
        'beforeWeek'=>['state'=>'accepted','created'=>$week->getTimestamp()-1],
        'uncertain'=>['state'=>'uncertain','created'=>$day->getTimestamp()],
        'pending'=>['state'=>'pending','created'=>$day->getTimestamp()],
        'future'=>['state'=>'accepted','created'=>$counterNow+60],
        'pacedAcrossMidnight'=>['state'=>'accepted','created'=>$day->getTimestamp()-1,'submittedAt'=>$day->getTimestamp()]
    ];
    file_put_contents($counterFile,"<?php exit; ?>\n".json_encode($seed));
    $counter=new JamieRelay($secret,$counterFile,1800,fn()=>true,null,fn()=>$counterNow);
    $counts=$counter->status()['sent'];
    check($counts['today']===($day==$week?3:2),'Wrong Brussels day count');
    check($counts['week']===3,'Wrong Monday week count');
    check($counts['timezone']==='Europe/Brussels'&&$counts['weekStartsOn']==='monday','Missing calendar scope');
}
echo "Dag- en weektellers met wintertijd en zomergrenzen gecontroleerd.\n";

$bccNow=2000000000.0;$bccHeaders=[];$bccTimes=[];$bccFile='/tmp/jamie-tests/bcc.php';
$bccClock=function()use(&$bccNow){return $bccNow;};$bccSleep=function($us)use(&$bccNow){$bccNow+=$us/1000000;};
$bccRelay=new JamieRelay($secret,$bccFile,1800,function($to,$subject,$body,$headers)use(&$bccHeaders,&$bccTimes,&$bccNow){$bccHeaders[]=$headers;$bccTimes[]=$bccNow;return true;},null,$bccClock,$bccSleep);
for($i=0;$i<15;$i++){$bccMessage=$p;$bccMessage['id']='bcc_confirmation_'.str_pad((string)$i,8,'0',STR_PAD_LEFT);$bccMessage['bccPremiere']=true;$bccRelay->send($bccMessage);}
check($bccHeaders[0]['Bcc']===JamieRelay::SENDER,'BCC destination is not fixed');check($bccRelay->status()['limits']['minute']['used']===30,'BCC copies do not count toward limits');check($bccTimes[14]-$bccTimes[0]>=56,'BCC messages are not paced');
$bad=$bccMessage;$bad['bccPremiere']='other@example.com';rejects(fn()=>$bccRelay->send($bad),400);
$before=count($bccHeaders);$bccRelay->send($bccMessage);check(count($bccHeaders)===$before,'BCC resend duplicated original');
echo "Vaste BCC, ontvangerlimieten en deduplicatie gecontroleerd.\n";
