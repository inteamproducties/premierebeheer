# one.com mailservice

Alleen voor de bestaande one.com PHP-webhosting. De website blijft op Wix; de tool blijft op GitHub Pages. De service gebruikt de lokale PHP `mail()`-functie die one.com voor eigen webhosting aanbeveelt. Er is geen mailboxwachtwoord nodig. Afzender, antwoordadres en envelopafzender staan vast op `premiere@inteam-producties.be`.

Bronnen: https://help.one.com/hc/en-us/articles/115005594305-Can-I-use-your-SMTP-server-to-send-emails · https://www.php.net/manual/en/function.mail.php

## Plaatsen

1. Maak een aparte hostingmap en een nieuw subdomein dat uitsluitend naar de one.com-hosting verwijst. Bijvoorbeeld `premieremail.inteam-producties.be`; dit is een voorstel, nog geen geconfigureerd adres. Gebruik de hosting-IP's uit het configuratiescherm. Wijzig de bestaande Wix-records voor het hoofddomein en www niet. Controleer eerst waar de nameservers beheerd worden; DNS-wijzigingen horen bij die beheerder. Activeer een geldig HTTPS-certificaat voor het nieuwe adres.
2. Upload uitsluitend `relay.php`, `status.php`, `send.php`, `.htaccess` en de map `private` met haar `.htaccess` naar die map. PHP >=8.1 is vereist; het huidige one.com-scherm toont PHP 8.5.
3. Kopieer `config.example.php` op de server naar `private/config.php`. Vul een nieuw cryptografisch willekeurig geheim van minimaal 32 tekens in ; de service bewaakt 30 mails per voortschrijdende minuut, met minstens twee seconden tussen verzendpogingen. De interne uurgrens van 1800 is geen bevestigd one.com-quotum; hun exacte uurlimiet is onbekend. Zet enabled pas op true als de configuratie gecontroleerd is. De echte configuratie en het verzendregister horen nooit in GitHub of GitHub Pages.
4. Stel in de Apps Script-projecteigenschappen `MAIL_RELAY_URL` in op de HTTPS-map-URL zonder trailing slash of parameters. Stel `MAIL_RELAY_SECRET` in op hetzelfde geheim. Deze waarden staan niet in het openbare config.js of de gastpagina.
5. Neem het bijgewerkte Apps Script-manifest over, autoriseer de extra scope voor externe HTTP-verzoeken en werk de webapp-implementatie bij.
6. Controleer dat `private/config.php` en `private/ledger.php` niet via HTTP leesbaar zijn, dat maplijsten uit staan en dat een niet-ondertekend serviceverzoek wordt geweigerd. De service retourneert geen geheimen of persoonsgegevens in foutmeldingen.
7. Doe een gecontroleerde proefmail naar een afgesproken eigen adres en bekijk de ontvangen headers, From/Reply-To, spamplaatsing en SPF/DKIM/DMARC-resultaten. De domeininstellingen moeten one.com's maildienst toestaan. `mail()` true betekent aangeboden voor aflevering, geen bewijs van ontvangst.
8. Pas daarna verzending in het Google-beheer inschakelen en echte gasten klaarzetten. Er is geen automatische Gmail-terugval.

## Contract

- GET `/status.php`: retourneert vast afzenderadres en resterende lokale verzendlimiet. Dit controleert configuratie/opslag, niet daadwerkelijke mailaflevering.
- POST `/send.php`: JSON met precies `id`, `to`, `name`, `subject`, `body`, `htmlBody`. Eén ontvanger per verzoek. Er zijn geen bijlagen, CC/BCC of vrij instelbaar afzenderadres.
- Headers: `X-Jamie-Timestamp` (Unix-seconden) en `X-Jamie-Signature` (hex HMAC-SHA256).
- Te ondertekenen bytes: `METHOD + "\n" + canonicalPath + "\n" + timestamp + "\n" + body`. De canonicalPath is `/status` of `/send`, zonder `.php`; de Apps Script-client gebruikt hetzelfde contract. De JSON-body wordt exact ondertekend, inclusief UTF-8-tekens. Maximaal vijf minuten klokverschil.
- `id` is stabiel per uitnodigingsjob of bevestigingswijziging. Het register houdt alleen ID, inhoudshash, status en tijdstip bij. Het bewaart geen ontvangers, mailinhoud, mailboxwachtwoord of sleutel.
- Intent wordt onder bestandslock opgeslagen voor de maildienst wordt aangeroepen. Een reeds geaccepteerd identiek verzoek retourneert succes zonder opnieuw te mailen. Een onzekere uitkomst wordt nooit automatisch opnieuw verstuurd. Controleer ontvangst voordat een beheerder handmatig herstel uitvoert.
- De voortschrijdende minuut- en uurtellers tellen ook onzekere verzendingen. Het register is noodzakelijk voor dubbele-verzendbeveiliging: niet wissen of roteren zonder gecontroleerd bewaarbeleid en backup. Deze kleine service is bedoeld voor de première-uitnodigingen, geen algemene bulkmaildienst.

## Testen

Met een lokaal geïnstalleerde PHP 8.1+:

```sh
php tests/mail-service.test.php
```

Uitvoeren vanuit de repositorymap. De tests gebruiken een eigen tijdelijke map en een gemockte mailfunctie. Verwijder uitsluitend hun testregisters voor een tweede run. Er wordt nooit een echte mail verstuurd. PHP 8.5 WebAssembly-controles verifiëren de logica en MIME-opbouw; live Apache-toegangsbescherming, bestandslocking op one.com en mailaflevering vereisen nog controle op de echte hosting.

## Aparte beheerproxy (voorbereid)

`admin.php` en `admin-proxy.php` verzorgen de nieuwe serververbinding voor het zelfstandige beheer. Deze functie heeft een eigen schakelaar `admin_enabled` en een eigen geheim. De mailverzending hoeft hiervoor niet ingeschakeld te worden. De server vereist PHP cURL met werkende HTTPS-certificaatcontrole. In de private configuratie komen daarnaast `admin_origins`, `apps_script_url` en `admin_bridge_secret`; zie het voorbeeldbestand en de migratie-instructies in de hoofd-README. Nooit het echte configuratiebestand uploaden naar GitHub.

De productie-installatie en verbindingstest moeten nog worden uitgevoerd. De proxy wordt niet voor gasten-API's gebruikt. De gastpagina blijft voorlopig de bestaande Apps Script-uitnodigingspagina gebruiken.

Geverifieerd 7 december 2026: https://help.one.com/hc/en-us/articles/115005594205-What-limitations-apply-to-email-size-and-sending — PHP 60/minuut; de 250/uur geldt voor mailclients/Webmail. One.com bevestigde op 9 december 2026 een gedeeld PHP-quotum per domein en een onbekende uurlimiet, los van Outlook/Webmail. Het register telt alleen deze tool, geen andere scripts op dezelfde hosting. HTTP 429 vóór acceptatie laat de job wachten; onzekere verzendingen worden niet herhaald.

## Kopieën in Verzonden items
`sent-archive.php` koppelt via TLS (imap.one.com:993) met de bestaande mailbox. In Beheer → Instellingen vult de beheerder één keer het mailboxwachtwoord in en geeft expliciet toestemming voor versleutelde opslag op one.com. Het wachtwoord wordt nooit naar Apps Script doorgestuurd. `private/sent-mailbox.php` bevat uitsluitend AES-256-GCM ciphertext; de bestaande relay secret is nodig voor ontsleuteling. Maak geen publieke kopie van private bestanden.

Alleen nieuwe door PHP mail geaccepteerde mails worden gekopieerd. Het systeem kan geen daadwerkelijke inboxaflevering vaststellen. Het verstuurregister wordt eerst veilig bijgewerkt; archiveringsfouten veroorzaken geen herverzending. Een beschermde tijdelijke MIME-kopie blijft staan tot IMAP-opslag is bevestigd. Bij statuscontrole en de volgende verzending worden wachtende kopieën opnieuw geprobeerd. Hetzelfde Message-ID wordt eerst opgezocht in Verzonden, om dubbele kopieën na een onderbroken APPEND te vermijden. Onzekere mailverzendingen worden niet gearchiveerd of automatisch herhaald. Oude mails zonder bewaarde MIME-inhoud worden niet achteraf gereconstrueerd.

Upload eerst sent-archive.php en vervolgens relay.php en admin-proxy.php. Behoud de volledige bestaande private/config.php. De IMAP-koppeling vereist geen PHP IMAP-extensie; er wordt uitsluitend met de vaste one.com-server en certificaatcontrole gewerkt.
