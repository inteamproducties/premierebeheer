<?php
// one.com PHP 8.5 mail wrapper passes an internal null parameter.
// Weak scalar coercion is required here; request fields are explicitly validated below.
declare(strict_types=0);
require_once __DIR__.'/sent-archive.php';

final class RelayError extends RuntimeException {
    public function __construct(public int $status, string $message) { parent::__construct($message); }
}

final class JamieRelay {
    public const SENDER = 'premiere@inteam-producties.be';
    public const MINUTE_LIMIT = 30;
    public const SEND_INTERVAL_SECONDS = 2.0;
    public function __construct(private string $secret, private string $ledger, private int $limit = 1800, private mixed $deliver = null, private ?SentArchive $archive = null, private mixed $clock = null, private mixed $sleep = null) {
        if (strlen($secret) < 32 || $limit < 1 || $limit > 3600) throw new RelayError(503, 'Service not configured');
        $this->clock ??= static fn() => microtime(true);
        $this->sleep ??= static fn(int $microseconds) => usleep($microseconds);
        $this->deliver ??= static fn($to, $subject, $body, $headers) => mail($to, $subject, $body, $headers, '-f' . self::SENDER);
    }
    public function authorize(string $method, string $path, string $stamp, string $signature, string $body): void {
        if (!preg_match('/^\d{10}$/D', $stamp) || abs(time() - (int)$stamp) > 300) throw new RelayError(401, 'Invalid authentication');
        $expected = hash_hmac('sha256', "$method\n$path\n$stamp\n$body", $this->secret);
        if (!hash_equals($expected, $signature)) throw new RelayError(401, 'Invalid authentication');
    }
    private function transact(callable $fn): array {
        $dir = dirname($this->ledger);
        if (!is_dir($dir) && !mkdir($dir, 0700, true)) throw new RelayError(503, 'Storage unavailable');
        $file = fopen($this->ledger, 'c+');
        if (!$file || !flock($file, LOCK_EX)) throw new RelayError(503, 'Storage unavailable');
        try {
            $raw = stream_get_contents($file);
            $prefix = "<?php exit; ?>\n";
            if ($raw !== '' && !str_starts_with($raw, $prefix)) throw new RelayError(503, 'Invalid storage');
            $rows = $raw === '' ? [] : json_decode(substr($raw, strlen($prefix)), true, 512, JSON_THROW_ON_ERROR);
            if (!is_array($rows)) throw new RelayError(503, 'Invalid storage');
            $persist = static function(array $rows) use ($file, $prefix): void {
                $data = $prefix . json_encode($rows, JSON_THROW_ON_ERROR);
                rewind($file);
                if (fwrite($file, $data) !== strlen($data) || !ftruncate($file, strlen($data)) || !fflush($file)) throw new RelayError(503, 'Storage failure; check before retrying');
                if (function_exists('fsync')) fsync($file);
            };
            return $fn($rows, $persist);
        } finally { flock($file, LOCK_UN); fclose($file); }
    }
    private function limits(array $rows): array {
        $now=($this->clock)();
        $used=static fn(int $seconds): int => array_sum(array_map(static fn($r)=>(int)($r['recipients']??1),array_filter($rows,static fn($r)=>($r['submittedAt']??$r['created'])>$now-$seconds)));
        $minute=$used(60);$hour=$used(3600);
        return ['minute'=>['limit'=>self::MINUTE_LIMIT,'used'=>$minute,'remaining'=>max(0,self::MINUTE_LIMIT-$minute),'intervalSeconds'=>self::SEND_INTERVAL_SECONDS],'hour'=>['limit'=>$this->limit,'used'=>$hour,'remaining'=>max(0,$this->limit-$hour),'derived'=>true,'internal'=>true,'providerLimitKnown'=>false]];
    }
    private function sentCounts(array $rows): array {
        $timestamp=($this->clock)();
        $now=(new DateTimeImmutable('@'.(int)$timestamp))->setTimezone(new DateTimeZone('Europe/Brussels'));
        $day=$now->setTime(0,0);
        $week=$day->modify('-'.((int)$day->format('N')-1).' days');
        $today=0;$thisWeek=0;
        foreach($rows as $row){
            if(($row['state']??'')!=='accepted')continue;
            $sent=(float)($row['submittedAt']??$row['created']??0);
            if($sent>$timestamp)continue;
            if($sent>=$day->getTimestamp())$today++;
            if($sent>=$week->getTimestamp())$thisWeek++;
        }
        return ['today'=>$today,'week'=>$thisWeek,'timezone'=>'Europe/Brussels','weekStartsOn'=>'monday'];
    }
    private function pace(array $rows, string $id): void {
        $target=0.0;foreach($rows as $key=>$row)if($key!==$id)$target=max($target,(float)($row['submittedAt']??$row['created'])+self::SEND_INTERVAL_SECONDS*(int)($row['recipients']??1));
        while(($wait=$target-($this->clock)())>0)($this->sleep)((int)ceil($wait*1000000));
    }
    private function remaining(array $rows): int {
        $limits=$this->limits($rows);return min($limits['minute']['remaining'],$limits['hour']['remaining']);
    }
    private function archivePending(array &$rows, callable $persist, int $maximum=2): void {
        if(!$this->archive?->configured())return;
        $processed=0;
        foreach($rows as $id=>&$row){
            if($row['state']!=='accepted'||($row['archive']??'')!=='pending')continue;
            if($processed++ >= $maximum)break;
            try {if($this->archive->save($id)){$row['archive']='saved';$persist($rows);$this->archive->discard($id);}}
            catch(Throwable $e){break;}// Mail was already accepted: retry only its mailbox copy.
        }
        unset($row);
    }
    public function status(): array { return $this->transact(function($rows,$persist){$this->archivePending($rows,$persist);return ['sender'=>self::SENDER,'remaining'=>$this->remaining($rows),'limits'=>$this->limits($rows),'sent'=>$this->sentCounts($rows),'configured'=>true,'archive'=>['configured'=>$this->archive?->configured()??false,'pending'=>count(array_filter($rows,fn($r)=>$r['state']==='accepted'&&($r['archive']??'')==='pending')),'saved'=>count(array_filter($rows,fn($r)=>($r['archive']??'')==='saved'))]];}); }
    public function send(array $p): array {
        $fields = array_keys($p); sort($fields);
        $expected = ['id','to','name','subject','body','htmlBody'];
        if(array_key_exists('bccPremiere',$p)){if($p['bccPremiere']!==true)throw new RelayError(400,'Invalid confirmation copy');$expected[]='bccPremiere';}
        sort($expected);
        if ($fields !== $expected) throw new RelayError(400, 'Invalid message fields');
        if (!is_string($p['id']) || !preg_match('/^[A-Za-z0-9_-]{16,120}$/D', $p['id'])) throw new RelayError(400, 'Invalid message ID');
        if (!is_string($p['to']) || strlen($p['to']) > 254 || !filter_var($p['to'], FILTER_VALIDATE_EMAIL) || preg_match('/[\r\n,;<>]/', $p['to'])) throw new RelayError(400, 'Exactly one recipient required');
        foreach (['name'=>100, 'subject'=>250, 'body'=>40000, 'htmlBody'=>100000] as $key=>$max) {
            if (!is_string($p[$key]) || $p[$key] === '' || strlen($p[$key]) > $max) throw new RelayError(400, 'Invalid message content');
        }
        if (preg_match('/[\r\n\x00]/', $p['name'].$p['subject'])) throw new RelayError(400, 'Invalid mail header');
        ksort($p); $digest = hash('sha256', json_encode($p, JSON_THROW_ON_ERROR));
        return $this->transact(function($rows, $persist) use ($p, $digest) {
            if (isset($rows[$p['id']])) {
                $old = $rows[$p['id']];
                if ($old['digest'] !== $digest) throw new RelayError(409, 'Message ID already used for different content');
                if ($old['state'] === 'accepted') {$this->archivePending($rows,$persist);return ['accepted'=>true, 'duplicate'=>true, 'sender'=>self::SENDER];}
                throw new RelayError(409, 'Previous send uncertain; check before retrying');
            }
            if ($this->remaining($rows) < (!empty($p['bccPremiere'])?2:1)) throw new RelayError(429, 'Rolling minute or hour sending limit reached');
            $rows[$p['id']] = ['digest'=>$digest,'state'=>'pending','created'=>($this->clock)(),'recipients'=>!empty($p['bccPremiere'])?2:1]; $persist($rows);
            $boundary = 'jamie-' . bin2hex(random_bytes(16));
            $headers = ['From'=>'=?UTF-8?B?'.base64_encode($p['name']).'?= <'.self::SENDER.'>', 'Reply-To'=>self::SENDER, 'Date'=>gmdate('D, d M Y H:i:s').' +0000', 'MIME-Version'=>'1.0', 'Content-Type'=>'multipart/alternative; boundary="'.$boundary.'"', 'Message-ID'=>'<'.$p['id'].'@inteam-producties.be>'];
            if(!empty($p['bccPremiere']))$headers['Bcc']=self::SENDER;
            $body = '';
            foreach (['text/plain'=>$p['body'], 'text/html'=>$p['htmlBody']] as $type=>$content) $body .= '--'.$boundary."\r\nContent-Type: $type; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n".chunk_split(base64_encode($content),76,"\r\n");
            $body .= '--'.$boundary."--\r\n";
            if($this->archive?->configured()){
                $mime='To: '.$p['to']."\r\nSubject: =?UTF-8?B?".base64_encode($p['subject'])."?=\r\n";
                foreach($headers as $key=>$value)$mime.=$key.': '.$value."\r\n";
                $mime.="\r\n".$body;$this->archive->stage($p['id'],$mime);$rows[$p['id']]['archive']='pending';$persist($rows);
            }
            $this->pace($rows,$p['id']);
            $rows[$p['id']]['submittedAt']=($this->clock)();$persist($rows);
            try {
                $ok = ($this->deliver)($p['to'], '=?UTF-8?B?'.base64_encode($p['subject']).'?=', $body, $headers);
            } catch (Throwable $e) { $ok = false; }
            $rows[$p['id']]['state'] = $ok ? 'accepted' : 'uncertain'; $persist($rows);
            if (!$ok) throw new RelayError(502, 'Mail submission failed or uncertain; check before retrying');
            $this->archivePending($rows,$persist);
            return ['accepted'=>true, 'duplicate'=>false, 'sender'=>self::SENDER];
        });
    }
}

function jamie_endpoint(string $method, string $path): void {
    ini_set('display_errors', '0');
    header('Content-Type: application/json'); header('Cache-Control: no-store'); header('X-Content-Type-Options: nosniff');
    try {
        if (($_SERVER['REQUEST_METHOD'] ?? '') !== $method) throw new RelayError(405, 'Method not allowed');
        $body = file_get_contents('php://input', false, null, 0, 200001);
        if ($body === false || strlen($body) > 200000) throw new RelayError(413, 'Request too large');
        $file = __DIR__.'/private/config.php';
        if (!is_file($file)) throw new RelayError(503, 'Service not configured');
        $cfg = require $file;
        if (!is_array($cfg) || !($cfg['enabled'] ?? false)) throw new RelayError(503, 'Service disabled');
        $relay = new JamieRelay((string)($cfg['secret'] ?? ''), __DIR__.'/private/ledger.php', 1800, null, new SentArchive(__DIR__.'/private',(string)($cfg['secret']??'')));
        $relay->authorize($method, $path, $_SERVER['HTTP_X_JAMIE_TIMESTAMP'] ?? '', $_SERVER['HTTP_X_JAMIE_SIGNATURE'] ?? '', $body);
        if ($method === 'POST' && !str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) throw new RelayError(415, 'JSON required');
        $result = $method === 'GET' ? $relay->status() : $relay->send(json_decode($body, true, 32, JSON_THROW_ON_ERROR));
        http_response_code(200); echo json_encode($result, JSON_THROW_ON_ERROR);
    } catch (RelayError $e) { http_response_code($e->status); echo json_encode(['error'=>$e->getMessage()]); }
    catch (JsonException|TypeError $e) { http_response_code(400); echo '{"error":"Invalid request"}'; }
    catch (Throwable $e) { http_response_code(503); echo '{"error":"Service unavailable"}'; }
}
