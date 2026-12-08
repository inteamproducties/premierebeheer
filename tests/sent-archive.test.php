<?php
declare(strict_types=1);
require_once __DIR__.'/../mail-service/relay.php';
require_once __DIR__.'/../mail-service/admin-proxy.php';
function check(bool $ok,string $label): void {if(!$ok)throw new RuntimeException($label);echo "OK $label\n";}
final class FakeSentIO implements SentImapTransport {
    private array $lines=["* OK ready\r\n"];
    private string $appendTag='';
    public function __construct(private object $remote){}
    public function readLine(): string {if(!$this->lines)throw new RuntimeException('Lost ACK');return array_shift($this->lines);}
    public function write(string $data): void {
        if($this->appendTag!==''){
            preg_match('/Message-ID: (<[^>]+>)/',$data,$m);$this->remote->ids[]=$m[1];$this->remote->appends++;$this->remote->mime=$data;
            if(!$this->remote->loseAck)$this->lines[]=$this->appendTag." OK appended\r\n";
            $this->appendTag='';return;
        }
        preg_match('/^(A\d+) (.*)\r\n$/s',$data,$m);$tag=$m[1];$command=$m[2];
        if(str_starts_with($command,'LOGIN ')){$this->remote->logins++;$this->lines[]=$tag." OK login\r\n";}
        elseif(str_starts_with($command,'LIST ')){$this->lines[]="* LIST (\\HasNoChildren \\Sent) \".\" \"INBOX.Sent\"\r\n";$this->lines[]=$tag." OK listed\r\n";}
        elseif(str_starts_with($command,'SELECT '))$this->lines[]=$tag." OK selected\r\n";
        elseif(str_starts_with($command,'UID SEARCH ')){
            $found=false;foreach($this->remote->ids as $id)if(str_contains($command,$id))$found=true;
            $this->lines[]=$found?"* SEARCH 12\r\n":"* SEARCH\r\n";$this->lines[]=$tag." OK searched\r\n";
        }elseif(str_starts_with($command,'APPEND ')){$this->appendTag=$tag;$this->lines[]="+ ready\r\n";}
        else throw new RuntimeException('Unexpected IMAP command');
    }
    public function close(): void {}
}
$dir='/tmp/sent-tests';mkdir($dir,0700,true);$remote=(object)['ids'=>[],'appends'=>0,'logins'=>0,'mime'=>'','loseAck'=>false,'unavailable'=>false];
$connect=function()use($remote){if($remote->unavailable)throw new RuntimeException('private connection detail');return new FakeSentIO($remote);};
$archive=new SentArchive($dir,str_repeat('relay-key-',5),$connect);
check(!$archive->configured(),'geen koppeling zonder mailboxconfig');
$r=$archive->configure('password-"quoted"-\\secret');check($r['folder']==='INBOX.Sent','bestaande Sent-map gevonden zonder nieuwe map te maken');
check($archive->configured(),'versleutelde configuratie kan worden geopend');
check(!str_contains(file_get_contents($dir.'/sent-mailbox.php'),'password-'),'wachtwoord niet als platte tekst opgeslagen');
$count=0;$relay=new JamieRelay(str_repeat('relay-key-',5),$dir.'/ledger.php',3600,function()use(&$count){$count++;return true;},$archive);
$p=['id'=>'archive_message_0001','to'=>'gast@example.com','name'=>'InTeam','subject'=>'Test · kopie','body'=>'Hallo Jan','htmlBody'=>'<p>Hallo Jan</p>'];
check($relay->send($p)['accepted'],'mail geaccepteerd');check($remote->appends===1&&$count===1,'één verzending en één mailboxkopie');
check(str_contains($remote->mime,'To: gast@example.com')&&str_contains($remote->mime,'Subject: =?UTF-8?B?')&&str_contains($remote->mime,'Content-Type: text/html'),'kopie bewaart ontvanger, onderwerp en volledige MIME-opmaak');
check($relay->send($p)['duplicate']&&$remote->appends===1&&$count===1,'dubbel verzoek verzendt en archiveert niet opnieuw');
check($relay->status()['archive']['pending']===0&&$relay->status()['archive']['saved']===1,'kopiestatus zichtbaar zonder inhoud of wachtwoord');
$remote->unavailable=true;$p['id']='archive_message_0002';check($relay->send($p)['accepted'],'tijdelijke archieffout maakt verzending niet ongedaan');check($count===2&&$relay->status()['archive']['pending']===1,'alleen kopie wacht op herpoging');
$remote->unavailable=false;$relay->status();check($count===2&&$remote->appends===2,'herstel bewaart alleen kopie zonder herverzending');
$remote->loseAck=true;$p['id']='archive_message_0003';$relay->send($p);check($relay->status()['archive']['pending']===0,'bestaande kopie teruggevonden na verloren APPEND-bevestiging');check($count===3&&$remote->appends===3,'verloren bevestiging geeft geen dubbele kopie');
$failure=new JamieRelay(str_repeat('relay-key-',5),$dir.'/failed.php',3600,fn()=>false,$archive);$p['id']='archive_message_0004';try{$failure->send($p);}catch(RelayError $e){}check($remote->appends===3,'onzekere verzending wordt niet gearchiveerd');
$forwarded=[];$proxy=new JamieAdminProxy('https://script.google.com/macros/s/test/exec',str_repeat('s',64),function($m,$u,$body)use(&$forwarded){$forwarded[]=json_decode(json_decode($body,true)['payload'],true);return ['status'=>200,'body'=>'{"ok":true,"result":{}}'];});
jamie_admin_dispatch($proxy,json_encode(['method'=>'configureSentArchive','args'=>['session','mailbox-password-never-to-google']]),$archive);
check(!str_contains(json_encode($forwarded),'mailbox-password'),'mailboxwachtwoord nooit naar Google verstuurd');
check($forwarded[0]['method']==='adminApi'&&$forwarded[0]['args'][1]==='snapshot','Google controleert bestaande beheersessie vóór mailboxwijziging');
$denied=new JamieAdminProxy('https://script.google.com/macros/s/test/exec',str_repeat('s',64),fn()=>['status'=>200,'body'=>'{"ok":false,"error":"Geen toegang"}']);$before=$remote->logins;
check(!jamie_admin_dispatch($denied,json_encode(['method'=>'configureSentArchive','args'=>['bad','password']]),$archive)['ok']&&$before===$remote->logins,'ongeldige beheersessie krijgt geen mailboxactie');
echo "Verzonden-items-tests geslaagd; geen externe verbindingen of echte mails.\n";
