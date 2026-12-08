<?php
declare(strict_types=1);
require_once __DIR__.'/sent-archive.php';

final class AdminProxyError extends RuntimeException {
    public function __construct(public int $status, string $message) { parent::__construct($message); }
}
final class JamieAdminProxy {
    public function __construct(private string $url, private string $secret, private mixed $transport = null) {
        if (!preg_match('~^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$~D', $url) || strlen($secret) < 32) throw new AdminProxyError(503, 'De beheerverbinding wordt nog ingesteld.');
        $this->transport ??= [self::class, 'http'];
    }
    public function forward(string $raw): array {
        if (strlen($raw) > 900000) throw new AdminProxyError(413, 'Het verzoek is te groot.');
        try { $p = json_decode($raw, true, 32, JSON_THROW_ON_ERROR); } catch (JsonException $e) { throw new AdminProxyError(400, 'Ongeldig beheerverzoek.'); }
        $arity = ['getAdminLoginConfig'=>0, 'loginAdmin'=>2, 'logoutAdmin'=>1, 'adminApi'=>3];
        if (!is_array($p) || count($p) !== 2 || !is_string($p['method'] ?? null) || !array_key_exists($p['method'], $arity) || !is_array($p['args'] ?? null) || !array_is_list($p['args']) || count($p['args']) !== $arity[$p['method']]) throw new AdminProxyError(400, 'Ongeldige beheeractie.');
        $stamp = (string)time(); $nonce = bin2hex(random_bytes(32));
        $signature = hash_hmac('sha256', "POST\n/admin\n$stamp\n$nonce\n$raw", $this->secret);
        $body = json_encode(['stamp'=>$stamp, 'nonce'=>$nonce, 'payload'=>$raw, 'signature'=>$signature], JSON_THROW_ON_ERROR);
        // Eén POST. Geen automatische herhaling van een mogelijk uitgevoerde mutatie.
        $r = ($this->transport)('POST', $this->url, $body);
        if (in_array($r['status'], [302, 303], true)) {
            $location = $r['location'] ?? '';
            if (!preg_match('~^https://script\.googleusercontent\.com/macros/echo\?[^\r\n]+$~D', $location)) throw new AdminProxyError(502, 'De Google-verbinding gaf een onverwachte doorverwijzing.');
            // ContentService geeft de response op een eenmalige Google-URL terug.
            $r = ($this->transport)('GET', $location, '');
        }
        if ($r['status'] !== 200) throw new AdminProxyError(502, 'Google is tijdelijk niet bereikbaar. Controleer de status voor je een actie herhaalt.');
        try { $result = json_decode($r['body'], true, 64, JSON_THROW_ON_ERROR); } catch (JsonException $e) { throw new AdminProxyError(502, 'De Google-verbinding gaf geen geldig antwoord.'); }
        if (!is_array($result) || !is_bool($result['ok'] ?? null) || ($result['ok'] && !array_key_exists('result', $result)) || (!$result['ok'] && !is_string($result['error'] ?? null))) throw new AdminProxyError(502, 'De Google-verbinding gaf geen geldig antwoord.');
        return $result;
    }
    public static function http(string $method, string $url, string $body): array {
        if (!function_exists('curl_init')) throw new AdminProxyError(503, 'De serververbinding wordt nog ingesteld.');
        $ch = curl_init($url); $response = ''; $location = '';
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>false, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS, CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2, CURLOPT_CONNECTTIMEOUT=>10, CURLOPT_TIMEOUT=>60, CURLOPT_CUSTOMREQUEST=>$method, CURLOPT_HTTPHEADER=>['Accept: application/json', 'Content-Type: application/json'], CURLOPT_WRITEFUNCTION=>static function($ch, $part) use (&$response) { if (strlen($response)+strlen($part)>4000000) return 0; $response.=$part; return strlen($part); }, CURLOPT_HEADERFUNCTION=>static function($ch, $line) use (&$location) { if (stripos($line, 'Location:')===0) $location=trim(substr($line,9)); return strlen($line); }]);
        if ($method==='POST') curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        $ok = curl_exec($ch); $status = curl_getinfo($ch, CURLINFO_RESPONSE_CODE); curl_close($ch);
        if ($ok===false) throw new AdminProxyError(502, 'De verbinding is onderbroken. Controleer de status voor je een actie herhaalt.');
        return ['status'=>$status, 'location'=>$location, 'body'=>$response];
    }
}
// Password stays on one.com; only the existing admin session is checked by Google.
function jamie_admin_dispatch(JamieAdminProxy $proxy,string $raw,SentArchive $archive): array {
    $p=json_decode($raw,true);
    if(!is_array($p)||($p['method']??'')!=='configureSentArchive')return $proxy->forward($raw);
    if(count($p)!==2||!is_array($p['args']??null)||!array_is_list($p['args'])||count($p['args'])!==2||!is_string($p['args'][0])||!is_string($p['args'][1]))throw new AdminProxyError(400,'Ongeldige mailboxkoppeling.');
    $auth=$proxy->forward(json_encode(['method'=>'adminApi','args'=>[$p['args'][0],'snapshot',(object)[]]],JSON_THROW_ON_ERROR));
    if(!$auth['ok'])return $auth;
    try {return ['ok'=>true,'result'=>$archive->configure($p['args'][1])];}
    catch(RuntimeException $e){throw new AdminProxyError(400,$e->getMessage());}
}
function jamie_admin_origin(array $cfg, string $origin): string {
    $allowed = $cfg['admin_origins'] ?? [];
    if (!is_array($allowed) || !in_array($origin, $allowed, true) || !preg_match('~^https://[a-z0-9.-]+$~D', $origin)) throw new AdminProxyError(403, 'Deze beheerpagina is niet toegestaan.');
    return $origin;
}
function jamie_admin_endpoint(): void {
    ini_set('display_errors', '0');
    header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');header('Vary: Origin');
    try {
        $file = __DIR__.'/private/config.php';
        if (!is_file($file)) throw new AdminProxyError(503, 'De beheerverbinding wordt nog ingesteld.');
        $cfg = require $file;
        if (!is_array($cfg) || !($cfg['admin_enabled'] ?? false)) throw new AdminProxyError(503, 'De beheerverbinding wordt nog ingesteld.');
        $origin = jamie_admin_origin($cfg, $_SERVER['HTTP_ORIGIN'] ?? '');
        header('Access-Control-Allow-Origin: '.$origin);header('Access-Control-Allow-Methods: POST, OPTIONS');header('Access-Control-Allow-Headers: Content-Type');
        $method = $_SERVER['REQUEST_METHOD'] ?? '';
        if ($method==='OPTIONS') {http_response_code(204);return;}
        if ($method!=='POST') throw new AdminProxyError(405, 'Ongeldig beheerverzoek.');
        if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) throw new AdminProxyError(415, 'JSON vereist.');
        $raw = file_get_contents('php://input', false, null, 0, 900001);
        if ($raw===false || strlen($raw)>900000) throw new AdminProxyError(413, 'Het verzoek is te groot.');
        $proxy = new JamieAdminProxy((string)($cfg['apps_script_url'] ?? ''), (string)($cfg['admin_bridge_secret'] ?? ''));
        echo json_encode(jamie_admin_dispatch($proxy,$raw,new SentArchive(__DIR__.'/private',(string)($cfg['secret']??''))), JSON_THROW_ON_ERROR);
    } catch (AdminProxyError $e) {http_response_code($e->status);echo json_encode(['ok'=>false,'error'=>$e->getMessage()]);}
    catch (Throwable $e) {http_response_code(503);echo '{"ok":false,"error":"De beheerverbinding is tijdelijk niet beschikbaar."}';}
}
