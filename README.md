# InTeam · premièrebeheer

Een algemeen premièrebeheer voor InTeam Producties. Voeg voorstellingen en premières toe, beheer gasten en persoonlijke reservatielinks, en maak per voorstelling de mails en welkomstpagina op. Google Sheets bewaart de gegevens, Google Apps Script verwerkt ze en de one.com-service verstuurt mails vanuit premiere@inteam-producties.be.

## Gebruik

- **Voorstellingen**: voeg een voorstelling met een unieke code, titel, première, datum/uur, locatie, antwoorddeadline en capaciteit toe. Nieuwe voorstellingen staan standaard gesloten. Voor meerdere premières van dezelfde productie voeg je afzonderlijke codes toe met dezelfde voorstellingstitel.
- **Mailopmaak**: kies de voorstelling en het mailtype: uitnodiging, herinnering, reservatiebevestiging of afmelding. Bewerk onderwerp, titel, tekst, knop en voetregel. Gebruik Vet/Cursief en persoonlijke velden. Afbeelding, kleuren en welkomsttekst gelden voor de hele voorstelling.
- **Voorbeeld**: de editor gebruikt fictieve gegevens van Jan Voorbeeld en dezelfde renderer als de server. Opslaan verstuurt niets. Wachtende mails gebruiken het ontwerp dat geldt op het verzendmoment.
- **Gastenlijst**: voeg gasten toe of importeer vijf kolommen: Voornaam, Achternaam, E-mail, Evenementcode en Max plaatsen. De code staat op de voorstellingskaart. Persoonlijke links en bestaande antwoorden blijven behouden bij wijzigen van voorstellingsteksten.
- **Manueel bevestigen**: voeg de gast eerst toe en kies daarna Bewerken → Manueel bevestigen. Kies expliciet het aantal personen. Dit bewaart de reservatie en verstuurt alleen de bevestiging met dezelfde persoonlijke wijzigingslink. Wachtende uitnodigingen en herinneringen vervallen. Bij uitgeschakelde verzending of een limiet wacht de bevestiging op de bestaande trigger. Onzekere verzendingen vereisen controle en worden niet automatisch herhaald.
- **Mailwachtrij**: zet mails klaar en verwerk ze wanneer verzending actief staat. Onzekere verzendingen worden nooit automatisch opnieuw geprobeerd.

Persoonlijke velden: `{naam}`, `{voorstelling}`, `{premiere}`, `{datum}`, `{locatie}`, `{adres}`, `{aantal}`, `{maxplaatsen}`, `{link}`. De persoonlijke uitnodigingsknop blijft altijd aanwezig. Vrije HTML is niet nodig en wordt als tekst weergegeven.

## Gegevens en compatibiliteit

Bestaande Jamie-gasten, reservaties, evenementcodes en links blijven geldig. Het algemene beheer is gepubliceerd onder de repositorynaam premierebeheer. De interface heet InTeam Premièrebeheer.

De private Sheet bevat Gasten, Evenementen, Instellingen, Mailwachtrij en Logboek. Evenementen behoudt kolommen A:H en gebruikt aanvullend I **Voorstelling** en J **Mailopmaak** (JSON). Oude Jamie-rijen zonder I/J krijgen automatisch een titel en standaardopmaak. Een ontwerp aanpassen verandert geen bestaande reservaties. Houd kolom J intact en gebruik de visuele editor.

Afbeeldingen moeten publiek toegankelijk zijn via HTTPS. De server haalt ze niet op; het mailprogramma of de gastbrowser laadt de afbeelding. Persoonsgegevens, uitnodigingssleutels, wachtwoorden en servicesleutels horen nooit in GitHub.

## Demo en verificatie

Start `python3 -m http.server 8765 --bind 127.0.0.1` vanuit deze map. Open `beheer-demo.html` of `demo.html?demo=1`. Demo’s bevatten fictieve gegevens en versturen geen mails. Wijzigingen verdwijnen bij herladen.

Genereer na wijzigingen aan het beheertemplate of de renderer de statische pagina’s opnieuw:

```sh
python3 scripts/build-standalone-admin.py
node --test tests/*.test.cjs
```

De mailservice begrenst deze tool tot 30 verzendingen per voortschrijdende minuut en spreidt ze met minstens twee seconden tussen de daadwerkelijke verzendpogingen. De gedeelde, vergrendelde ledger bewaart dit tempo ook na herstarts en bij gelijktijdige verzoeken. De interne uurgrens van 1800 is uitsluitend een eigen bovengrens; het exacte one.com-uurquotum is onbekend. De PHP-mailfunctie van one.com vereist scalar coercion in relay.php wegens een interne null-parameter in hun PHP 8.5-mailwrapper. Alle verzoekvelden worden afzonderlijk gevalideerd. HTTPS en ondertekende verzoeken blijven verplicht.

## Installatie en onderhoud

Gebruik het private werkboek en Apps Script-project van het InTeam-account. Plaats Code.gs, AdminBackend.gs, AuthBackend.gs, BridgeBackend.gs en MailTemplate.gs, de HTML-bestanden Index en Admin en het manifest uit apps-script in het project. MailTemplate.gs kan bij installatie ook achteraan Code.gs worden opgenomen: gebruik de renderer slechts één keer.

Voer setup_ uitsluitend uit vanuit het bedoelde werkboek en het InTeam-account. De functie bewaart bestaande tabbladen, registreert het werkboek en installeert één trigger voor processMailQueue_ om de tien minuten. De Sheet blijft privé.

Private Script Properties: SHEET_ID, SENDER_EMAIL, ADMIN_LOGIN, MAIL_RELAY_URL, MAIL_RELAY_SECRET en ADMIN_BRIDGE_SECRET. De mail- en beheersleutels zijn verschillend. Gebruik de voorbeeldconfiguratie in mail-service als handleiding voor one.com; bewaar de echte configuratie uitsluitend in private/config.php. Die map moet via Apache afgeschermd blijven.

Het beheer blijft rechtstreeks op GitHub Pages staan. config.js bevat alleen de publieke Apps Script-URL en de HTTPS-beheerproxy. admin.php ondertekent elk verzoek naar Google; alleen expliciete operaties worden doorgelaten. Iedere beheeractie vereist ook een geldige accountsessie. Google-accountcookies zijn niet nodig voor medebeheerders. De login gebruikt PBKDF2, 600.000 iteraties, een serververifier en afzonderlijke sessies van 30 dagen. De browser bewaart alleen het sessietoken en de einddatum, geen wachtwoord. Uitloggen trekt het token meteen serverzijdig in. De server bewaart maximaal 20 actieve sessies als tokenhashes in private Script Properties, zodat cacheverlies niemand opnieuw laat aanmelden.

Publiceer eerst de bijgewerkte Apps Script-webapp onder dezelfde implementatie-URL en daarna de gegenereerde GitHub-pagina’s. De PHP-service en bestaande persoonlijke links blijven dezelfde. Markeer de uitgebreide Evenementen-kolommen I en J als Voorstelling en Mailopmaak. Bestaande rijen hoeven niet opnieuw aangemaakt te worden.

Bij een nieuwe omgeving: controleer Apache-afscherming, HTTPS, ondertekende status, inloggen, lezen, een beheerwijziging en één geautoriseerde testmail. Schakel algemene verzending pas in wanneer de inhoud en de verzendservice zijn gecontroleerd. De huidige productieomgeving heeft een geslaagde testuitnodiging afgeleverd op 7 december 2026.

Voornaam en achternaam worden apart opgeslagen in Gasten (kolommen O/P); kolom A blijft de volledige naam. Bestaande namen worden eenmaal op de eerste spatie gesplitst en kunnen in het beheer worden gecorrigeerd. Persoonlijke aanspreking en `{naam}` gebruiken de voornaam; `{voornaam}`, `{achternaam}` en `{volledigenaam}` zijn beschikbaar in de mailopmaak. De oude vierkolomsimport blijft bruikbaar.

Geverifieerd 7 december 2026: https://help.one.com/hc/en-us/articles/115005594205-What-limitations-apply-to-email-size-and-sending — PHP 60/minuut; de 250/uur geldt voor mailclients/Webmail. One.com bevestigde op 9 december 2026 dat PHP-scripts op hetzelfde domein één quotum delen, los van Outlook/Webmail. Er geldt ook een onbekende uurlimiet; bij overschrijding kunnen mails worden geweigerd. Ons register telt alleen deze tool, geen andere scripts. HTTP 429 vóór acceptatie laat de job wachten; onzekere verzendingen worden niet herhaald.

## Interne plaatsing · Arenberg

Het tabblad **Plaatsing** gebruikt de 781 plaatsnamen en coördinaten van het publieke Jamie-zaalplan van Arenberg/Ticketmatic, gecontroleerd op 9 december 2026. Het plan toont de volledige parterre, balkon/loges en het rolstoelplatform, zonder verkoopstatus. De bron is https://apps.ticketmatic.com/widgets/kl/flow/arenberg?event=853727900447&l=nl. Logeplaatsen hebben een intern nummer; Arenberg werkt daar met vrije plaatskeuze.

Selecteer stoelen of een rij en kies **Blokkeren voor première**. Alleen die plaatsen zijn intern toewijsbaar. Kies daarna een bevestigde gast of perscontact en gebruik **Selectie toewijzen**. Categorieprioriteiten bepalen de volgorde van de gasten. De kaart wijzigt geen tickets, mailwachtrij, reservatieantwoorden of ingestelde capaciteit. De blokkering is een registratie van plaatsen die al bij Arenberg zijn voorzien; ze reserveert niets bij Ticketmatic. Toewijzingen worden nooit naar gasten gemaild of op de uitnodigingspagina getoond.

Opslag gebeurt per evenement in het private tabblad **Plaatsing**, met een revisienummer en maximaal vier JSON-fragmenten van 30.000 tekens. Alle wijzigingen vallen onder de bestaande beheersessie en ScriptLock. Een verouderde revisie wordt geweigerd. Toegewezen plaatsen kunnen pas uit de premièreselectie worden gehaald nadat hun toewijzing is verwijderd. Afmeldingen/verlaagde aantallen veranderen het plan niet automatisch: de overzichtstabel markeert ze voor controle. Gebruik CSV exporteren voor een interne plaatsingslijst.

Installeer ook **SeatingEngine.gs** en **SeatingBackend.gs** in Apps Script (of voeg beide eenmalig achteraan AdminBackend.gs toe). De statische beheerpagina’s bevatten dezelfde engine via het buildscript. Het achtergrondplan staat in assets/arenberg-reference.svg. Nieuwe locaties krijgen pas een plan nadat hun geometrie is toegevoegd; Arenberg wordt niet voor andere locaties hergebruikt.

### Bevestigde gasten in Google Sheets

Het tabblad **Bevestigde gasten**, direct naast Gasten, bevat één rij per bevestigde gast. De kolommen zijn Voornaam, Achternaam, E-mailadres, Voorstelling, Première, Bevestigde plaatsen, Categorie, Toegewezen stoelen, Toegewezen aantal en Plaatsingsstatus. Het overzicht gebruikt de pure customfunctie uit **SheetViews.gs** met de actuele cellen van Gasten, Evenementen, Plaatsing en Categorieën als argumenten. Bij bevestiging, afmelding of gewijzigde plaatsing berekent Sheets de lijst opnieuw; de functie verstuurt niets en leest geen externe gegevens. Bewerk brongegevens in Gasten en plaats gasten in de tool; overschrijf de formule in A2 niet.

Formule voor de Nederlandstalige Sheet:
`=BEVESTIGDEGASTEN(Gasten!A1:Q;Evenementen!A2:J;Plaatsing!A2:E;'Categorieën'!A2:B)`

Het zaalplan past op mobiele schermen. De +/− knoppen zoomen tot 500%; twee vingers zoomen rond hun middelpunt en één vinger verschuift het plan. Aanraakbewegingen selecteren geen stoelen. De rode lijnen en rijlabels staan in assets/arenberg-annotations.svg, boven de stoelen en zaalvlakken, met pointer-events:none.


### Kolomvolgorde Gasten

De zichtbare volgorde is Voornaam, Achternaam, Categorie, E-mail, Evenement, Antwoord, Aantal, Max plaatsen, Gezelschap, Naam, Actief, Verzendstatus, Bijgewerkt, Uitnodiging verstuurd, Bevestigingsmail, Persoonlijke link en Sleutel. Het script vertaalt deze kolommen op basis van hun vaste kopteksten naar interne indexes. Lezen en schrijven, import, reservaties en mailstatus blijven daardoor onafhankelijk van de zichtbare volgorde. Behoud de kolomnamen; ontbrekende of dubbele verplichte namen worden geweigerd. De bevestigde lijst ontvangt ook de kopteksten (Gasten!A1:Q) om dezelfde vertaling toe te passen.

### Persquotum per première

In **Perslijst** en **Voorstelling instellen** stel je een persquotum in (Evenementen, kolom K). Dit houdt plaatsen vrij zonder fictief perscontact. Capaciteitscontrole telt bevestigde gastplaatsen plus het hoogste van persquotum en plaatsen van echte perscontacten. Echte perscontacten gebruiken dus het quotum; overschrijding telt extra mee. Het quotum verstuurt geen mails en wijst geen specifieke stoelnummers toe. De interne kaart blijft apart beheerd.

Het bedieningspaneel naast de kaart heeft op desktop dezelfde hoogte als het zaalplan en een eigen schuifbalk. Selecteer een toegewezen stoel om de eigenaar te zien. Je kunt de selectie vrijmaken of **Geselecteerde plaatsing verplaatsen** kiezen: selecteer vervolgens evenveel vrije premièreplaatsen en sla de verplaatsing op. De wissel wordt als één wijziging met revisiecontrole opgeslagen; bij een fout blijven de oorspronkelijke toewijzingen behouden. Meerdere geselecteerde stoelen moeten van dezelfde gast zijn. Dit stuurt geen mails.

Op 100% past het volledige plan in de breedte én hoogte van het kaartframe. De zoom schaalt beide afmetingen; **Overzicht** herstelt 100% en de beginpositie. Mobiel knijpen en schuiven blijven beschikbaar bij inzoomen.

### Zalen en afzonderlijke werkbestanden

Beschikbare zaalplannen: Arenberg De Grote (781 plaatsen uit het Jamie-plan), Fakkeltheater Rode Zaal (268) en Fakkeltheater Zwarte Zaal (150). De twee Fakkelplannen volgen de officiële PDF-plannen, met podium onderaan. Bekijk ze zonder voorstelling op `zaalplannen.html`; kies bij Voorstelling instellen het juiste zaalplan. Een zaalwissel met bestaande premièreblokkeringen wordt geweigerd.

Nieuwe voorstellingen krijgen automatisch een eigen privé-Google-werkbestand. Kolom M van het oorspronkelijke tabblad Evenementen is de centrale bestandsindex. Het oorspronkelijke Jamie-bestand blijft behouden. Gasten, pers, categorieën, plaatsing, instellingen en mailwachtrij worden uit het actieve werkbestand gelezen en daarin opgeslagen. In de eigen Sheet kun je gasten invoeren; bij laden in het beheer worden ontbrekende persoonlijke links aangemaakt, zonder mails te versturen. Het bevestigde overzicht wordt bij wijzigingen in de tool en periodieke verwerking bijgewerkt. Voorstellingsinstellingen en mailopmaak beheer je via de tool. Nieuwe werkbestanden starten met verzending uitgeschakeld. De bestaande trigger verwerkt alle werkbestanden met dezelfde one.com-verzendlimieten.

`WorkbookBackend.gs` moet ook in het Apps Script-project staan (of één keer aan AdminBackend.gs worden toegevoegd). Het script gebruikt dezelfde bestaande spreadsheets-machtiging; er worden geen gastgegevens of werkbestand-ID's in de publieke frontend opgeslagen.

De knoppen voor het blokkeren en vrijgeven van premièreplaatsen staan apart naast de zaal- en rijselector boven het plan. De zijbalk is gericht op gastselectie en plaatsing.

De live voorbeeldselector wisselt tussen uitnodiging, herinnering, reservatiebevestiging, afmelding en de persoonlijke webpagina. De webpreview gebruikt hetzelfde gasttemplate met fictieve gegevens, zonder scripts of opslag. Praktische mailinformatie heeft gelabelde regels voor locatie en tijdschema; foyer en afhaaldeadline zijn instelbaar.


### Genodigden en reserves

Gasten hebben een Lijststatus (Genodigde of Reserve) en een Opmerking. In de gastenlijst kies je de lijst, selecteer je personen en gebruik je Naar genodigden. Dit maakt geen mail aan. Reserves kunnen niet worden geactiveerd, uitgenodigd of geplaatst en tellen niet mee bij bevestigde plaatsen. Onvolledige importregels blijven geblokkeerd met Controle nodig tot ze zijn aangevuld. Gasten met een antwoord of al verstuurde/klaargezette uitnodiging kunnen niet terug naar reserves. De bestaande kolomvolgorde blijft behouden; de twee nieuwe kolommen worden toegevoegd. Een import kan naast de vijf basiskolommen Categorie, Lijststatus en Opmerking bevatten.


Zoeken, sorteren en categorie- en antwoordfilters staan in de kolomkoppen van de gastenlijst.


De kolomkoppen gebruiken compacte sorteerpijlen. Categorie- en antwoordfilters klappen alleen op verzoek open.


De gastenlijst verbergt de kolom Première: de actieve voorstelling staat bovenaan.


De gastkolom gebruikt 22% van de tabelbreedte; lange namen en opmerkingen lopen door op een nieuwe regel.


Categorie en plaatsen staan gecentreerd. De compactere kolommen geven de actieknoppen ruimte op één regel.


Ook de antwoordkolom staat horizontaal en verticaal gecentreerd.


Categorie wijzigen gebeurt via Bewerken bij de gast; de groepsactie voor categorie is uit de balk verwijderd.


Een nieuwe bevestiging vereist een expliciete keuze van het aantal personen; de keuzelijst begint leeg. Bestaande bevestigde aantallen blijven zichtbaar bij bewerken.


Mailtekst, voetregel en welkomsttekst gebruiken een visuele editor met vet, cursief, opsommingen en opmaak wissen. De bestaande veilige tekstopslag en persoonlijke velden blijven behouden.


Het live webvoorbeeld toont dezelfde veilige tekstvormgeving binnen het oorspronkelijke tekstvak.


### Gastenlijst op desktop en mobiel

De werkbalk groepeert zoeken en lijstbeheer; bulkacties verschijnen bij een selectie, met een knop om die te wissen. Op mobiel verschijnen gasten als kaarten met dezelfde sorteer- en filtermogelijkheden. Structuur en selectiebediening zijn aangepast uit [Data Table Toolbar op 21st.dev](https://21st.dev/@skovhm/components/data-table-toolbar), met de bestaande InTeam-vormgeving en zonder extra framework. Gecontroleerd in de browser op desktop en op 390 px, en met 112 geslaagde Node-tests.

De zoekwerkbalk toont het aantal zichtbare gasten en maakt ook geselecteerde gasten buiten de huidige zoekresultaten herkenbaar.


### Verfijning van het beheer

Compactere kop en cijferkaarten, vaste afstanden, tabulaire cijfers, een herkenbare selectie en toetsenbordfocus. InTeam-logo, donkere kleuren, glaseffect en de kleuren van de voorstellingen blijven behouden. Toegepast met [Unslop van Damir Sokolovsky (@heydamir)](https://github.com/heydamir/unslop), CC BY 4.0. Controle op desktop en mobiel (390 px); alle 112 Node-tests slagen. Deze wijziging verandert geen gasten, plaatsingen of verzending.

Het zoeken gebruikt een vast lijnicoon; de actieve beheertab heeft een rustige onderstreping.


### Inklapbare mail-editor

Mailopmaak groepeert velden in Tekst, Praktische info en Vormgeving. De blokken klappen onafhankelijk open en dicht; ingevoerde waarden blijven behouden. De opslaanknop en wijzigingsstatus blijven bovenaan bereikbaar tijdens het scrollen, ook op mobiel. Een blok met een ongeldig verplicht veld opent bij opslaan automatisch. Het live voorbeeld blijft op desktop naast de editor staan. Getest met uitsluitend fictieve gegevens; er worden bij publiceren geen ontwerpen opgeslagen of mails verstuurd.

Op mobiel staat het voorbeeld onder de editor; de drie onderdelen blijven met het toetsenbord bedienbaar.

De opslagbalk vult de bovenkant van het mailformulier; status en opslaanknop volgen de veldmarges. Gecontroleerd op 897 px en 390 px, met gelijke linker- en rechteruitlijning.

De opslagbalk blijft tijdens het scrollen vaststaan met behoud van dezelfde veldmarges.


### Persoonlijke uitnodiging en laden

De uitnodigingspagina gebruikt één samenhangend vlak met het echte productiebeeld, de persoonlijke aanspreking, praktische informatie en het antwoordformulier. Kleuren en tekst komen uit de voorstellingsinstellingen. Ontwerpverfijning met [Unslop van Damir Sokolovsky](https://github.com/heydamir/unslop), CC BY 4.0; de hiërarchie voor evenementgegevens volgt [Event RSVP Card op 21st.dev](https://21st.dev/@cnippet-dev/components/v-card-19).

Apps Script levert de gevalideerde eigen uitnodiging meteen mee bij doGet; de extra getLocation/getInvitation-ronde vervalt. De JSON wordt voor inline gebruik geescaped. De buitenpagina toont onmiddellijk een laadmelding en verbergt die pas na een bericht met de juiste oorsprong en een willekeurige nonce. Alleen hoogte en achtergrond worden doorgegeven, geen gastgegevens. ResizeObserver houdt het frame passend; persoonlijke gegevens worden niet in browseropslag of een gedeelde cache bewaard. Bij een lange wachttijd verschijnt een herlaadknop. Bestaande links blijven geldig. Bevestigen vereist nog steeds een expliciet aantal personen. 116 Node-tests slagen, inclusief bootstrap-escaping en oorsprong/noncecontrole; ja/nee en wijzigen zijn alleen in de demo getest. Apps Script-versie 39 gepubliceerd onder dezelfde URL.


### Persoonlijke uitnodiging in Jamie-campagnestijl
De Jamie-uitnodiging volgt jamiethemusical.be met de officiële achtergrond, het portret, het showlogo en Bebas Neue. De persoonlijke tekst, praktische gegevens en RSVP blijven afzonderlijk leesbaar op desktop en mobiel. Andere producties en aangepaste afbeeldingen behouden hun eigen afbeelding en showkleuren.

De buitenpagina toont onmiddellijk laadfeedback. Gastgegevens komen mee met het eerste serververzoek, zonder extra getInvitation-aanvraag vanuit de browser. Een per verzoek willekeurige nonce en controle van de Google-origin beveiligen het bericht dat de pagina zichtbaar maakt en de iframehoogte aanpast. Er worden geen gastgegevens gecachet. De server draait op versie 40; 116 Node-tests slagen. Geen mails verstuurd of gastantwoorden gewijzigd tijdens deze publicatie.


### Uitnodiging: praktische gegevens en compacte compositie
De kop toont alleen het InTeam-logo. De Jamie-visual heeft minder lege bovenruimte en een groter showlogo. Het infoblok bevat de voorstellingstitel, datum, adres, foyeropening, ticketafhaaltijd, aanvang en verwacht einde inclusief twintig minuten pauze uit de showinstellingen. Bij Arenberg staat ook de link naar bereikbaarheid en parkeren. Het personenkeuzeveld blijft leeg en verplicht, met het pijltje 18 pixels van de rechterrand. Demo en beheervoorbeeld gebruiken hetzelfde ontwerp. Deze publicatie verstuurt geen mails.

## Betalende extra tickets

Gasten hebben een apart veld Betalende extra tickets binnen Max plaatsen. De overige plaatsen zijn vrijkaarten. De uitnodiging, herinnering en persoonlijke webpagina noemen deze verdeling. Bevestiging en praktische mail rekenen met het werkelijk bevestigde aantal: eerst de vrijkaarten, daarna de betalende tickets. Betaling gebeurt aan de genodigdenbalie, aan de ingang van de foyer. Een prijs of betaalstatus wordt niet verondersteld. Bewerken verstuurt geen mails. CSV exporteert het aantal; import ondersteunt een negende kolom Betalende extra tickets.
