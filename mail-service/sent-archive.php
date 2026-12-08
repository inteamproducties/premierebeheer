<?php
declare(strict_types=1);

interface SentImapTransport {
    public function readLine(): string;
    public function write(string $data): void;
    public function close(): void;
}
final class SentTlsTransport implements SentImapTransport {
    private mixed $stream;
    public function __construct() {
        $context=stream_context_create(['ssl'=>['verify_peer'=>true,'verify_peer_name'=>true,'peer_name'=>'imap.one.com','allow_self_signed'=>false]]);
        $this->stream=@stream_socket_client('tls://imap.one.com:993',$errno,$error,5,STREAM_CLIENT_CONNECT,$context);
        if (!$this->stream) throw new RuntimeException('Mailbox niet bereikbaar.');
        stream_set_timeout($this->stream,5);
    }
    public function readLine(): string {
        $line=fgets($this->stream,16385);
        if ($line===false || strlen($line)>16384 || !str_ends_with($line,"\n")) throw new RuntimeException('Mailboxverbinding onderbroken.');
        return $line;
    }
    public function write(string $data): void {
        while ($data!=='') { $n=fwrite($this->stream,$data);if(!$n)throw new RuntimeException('Mailboxverbinding onderbroken.');$data=substr($data,$n); }
    }
    public function close(): void {if(is_resource($this->stream))fclose($this->stream);}
}
final class SentImap {
    private int $seq=0;
    public function __construct(private SentImapTransport $io, string $password) {
        try {
            if(!preg_match('/^\* OK\b/i',$io->readLine()))throw new RuntimeException('Ongeldige mailboxbegroeting.');
            $this->command('LOGIN '.self::quote('premiere@inteam-producties.be').' '.self::quote($password));
        } catch(Throwable $e){$io->close();throw new RuntimeException('Aanmelden bij premiere@ lukt niet. Controleer het mailboxwachtwoord.');}
    }
    public static function quote(string $value): string {
        if(preg_match('/[\r\n\x00]/',$value))throw new RuntimeException('Ongeldige mailboxinvoer.');
        return '"'.str_replace(['\\','"'],['\\\\','\\"'],$value).'"';
    }
    private function response(string $tag): array {
        $lines=[];
        for($i=0;$i<2000;$i++){
            $line=$this->io->readLine();
            if(str_starts_with($line,$tag.' ')){
                if(!preg_match('/^'.preg_quote($tag,'/').' OK\b/i',$line))throw new RuntimeException('Mailboxbewerking geweigerd.');
                return $lines;
            }
            if(str_starts_with($line,'* BYE'))throw new RuntimeException('Mailboxverbinding onderbroken.');
            $lines[]=$line;
        }
        throw new RuntimeException('Ongeldig mailboxantwoord.');
    }
    private function command(string $command): array {$tag='A'.(++$this->seq);$this->io->write($tag.' '.$command."\r\n");return $this->response($tag);}
    public function sentFolder(): string {
        $folders=[];$special=null;
        foreach($this->command('LIST "" "*"') as $line){
            if(preg_match('/^\* LIST \(([^)]*)\) (?:"(?:[^"\\\\]|\\\\.)*"|NIL) ("(?:[^"\\\\]|\\\\.)*"|[^\r\n]+)\r?\n$/i',$line,$m)){
                $name=$m[2][0]==='"'?stripcslashes(substr($m[2],1,-1)):trim($m[2]);
                $folders[]=$name;if(preg_match('/(?:^|\s)\\\\Sent(?:\s|$)/i',$m[1]))$special=$name;
            }
        }
        $folder=$special??(in_array('INBOX.Sent',$folders,true)?'INBOX.Sent':(in_array('Sent',$folders,true)?'Sent':null));
        if(!$folder)throw new RuntimeException('De map Verzonden is niet gevonden. Open deze eerst in one.com Webmail.');
        return $folder;
    }
    public function select(string $folder): void {$this->command('SELECT '.self::quote($folder));}
    public function append(string $folder,string $messageId,string $mime): void {
        $this->select($folder);
        // Reconcile an earlier APPEND whose acknowledgement was lost; never append blindly.
        foreach($this->command('UID SEARCH HEADER Message-ID '.self::quote($messageId)) as $line)
            if(preg_match('/^\* SEARCH\s+\d/',$line))return;
        $tag='A'.(++$this->seq);$this->io->write($tag.' APPEND '.self::quote($folder).' (\\Seen) {'.strlen($mime)."}\r\n");
        for($i=0;$i<20;$i++){
            $line=$this->io->readLine();
            if(str_starts_with($line,'+')){$this->io->write($mime."\r\n");$this->response($tag);return;}
            if(str_starts_with($line,$tag.' ')||str_starts_with($line,'* BYE'))throw new RuntimeException('Kopie bewaren is geweigerd.');
        }
        throw new RuntimeException('Kopie bewaren is onderbroken.');
    }
    public function close(): void {$this->io->close();}
}
final class SentArchive {
    private mixed $connect;
    public function __construct(private string $dir,private string $secret,mixed $connect=null){$this->connect=$connect??static fn()=>new SentTlsTransport();}
    private function config(): ?array {
        $path=$this->dir.'/sent-mailbox.php';if(!is_file($path))return null;
        $c=require $path;if(!is_array($c))throw new RuntimeException('Mailboxkoppeling ongeldig.');
        $password=openssl_decrypt(base64_decode($c['ciphertext'],true),'aes-256-gcm',hash('sha256',$this->secret,true),OPENSSL_RAW_DATA,base64_decode($c['nonce'],true),base64_decode($c['tag'],true),'inteam-sent-mailbox-v1');
        if($password===false)throw new RuntimeException('Mailboxkoppeling kan niet worden geopend.');
        return ['password'=>$password,'folder'=>$c['folder']];
    }
    public function configured(): bool {try{return $this->config()!==null;}catch(Throwable $e){return false;}}
    private function atomic(string $path,string $contents): void {
        if(!is_dir($this->dir)&&!mkdir($this->dir,0700,true))throw new RuntimeException('Privéopslag niet bereikbaar.');
        $tmp=tempnam($this->dir,'.sent-');if(!$tmp)throw new RuntimeException('Privéopslag niet bereikbaar.');
        try {chmod($tmp,0600);if(file_put_contents($tmp,$contents,LOCK_EX)!==strlen($contents)||!rename($tmp,$path))throw new RuntimeException('Privéopslag niet bereikbaar.');}
        finally {if(is_file($tmp))unlink($tmp);}
    }
    public function configure(string $password): array {
        if($password===''||strlen($password)>1000||preg_match('/[\r\n\x00]/',$password))throw new RuntimeException('Vul het mailboxwachtwoord in.');
        $imap=new SentImap(($this->connect)(),$password);
        try {$folder=$imap->sentFolder();$imap->select($folder);}finally{$imap->close();}
        $nonce=random_bytes(12);$tag='';$cipher=openssl_encrypt($password,'aes-256-gcm',hash('sha256',$this->secret,true),OPENSSL_RAW_DATA,$nonce,$tag,'inteam-sent-mailbox-v1');
        if($cipher===false)throw new RuntimeException('Beveiligde opslag niet beschikbaar.');
        $config=['folder'=>$folder,'nonce'=>base64_encode($nonce),'tag'=>base64_encode($tag),'ciphertext'=>base64_encode($cipher)];
        $this->atomic($this->dir.'/sent-mailbox.php',"<?php\nreturn ".var_export($config,true).";\n");
        return ['configured'=>true,'folder'=>$folder];
    }
    private function spoolPath(string $id): string {return $this->dir.'/sent-'.hash('sha256',$id).'.php';}
    public function stage(string $id,string $mime): void {$this->atomic($this->spoolPath($id),"<?php exit; ?>\n".$mime);}
    public function discard(string $id): void {if(is_file($this->spoolPath($id)))unlink($this->spoolPath($id));}
    public function save(string $id): bool {
        $c=$this->config();if(!$c)return false;$path=$this->spoolPath($id);if(!is_file($path))return false;
        $raw=file_get_contents($path);$prefix="<?php exit; ?>\n";if(!str_starts_with($raw,$prefix))throw new RuntimeException('Ongeldige kopieopslag.');
        $imap=new SentImap(($this->connect)(),$c['password']);
        try {$imap->append($c['folder'],'<'.$id.'@inteam-producties.be>',substr($raw,strlen($prefix)));}finally{$imap->close();}
        return true;
    }
}
