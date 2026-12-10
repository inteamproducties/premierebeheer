#!/usr/bin/env python3
"""Leid het zelfstandige beheer af van hetzelfde beheertemplate als de Sheet."""
from pathlib import Path
import json
root = Path(__file__).resolve().parents[1]
(root / 'assets/seating-engine.js').write_text((root / 'apps-script/SeatingEngine.gs').read_text())
source = (root / 'apps-script/Admin.html').read_text()
invite_source = (root / 'apps-script/Index.html').read_text()
(root / 'demo.html').write_text(invite_source.replace("<?!= typeof bootstrapJson === 'string' ? bootstrapJson : 'null' ?>", 'null'))
guest_template = (root / 'apps-script/Index.html').read_text().split('<script>')[0] + '</body></html>'
source = source.replace("<?!= JSON.stringify(HtmlService.createHtmlOutputFromFile('Index').getContent().split('<script>')[0]+'</body></html>') ?>", json.dumps(guest_template, ensure_ascii=False))
engine = (root / 'apps-script/MailTemplate.gs').read_text()
source = source.replace('<?!= createSeatingEngine_.toString() ?>', (root / 'apps-script/SeatingEngine.gs').read_text())
source = source.replace('<?!= createMailEngine_().render ? createMailEngine_.toString() : "" ?>', engine)
(root / 'beheer-demo.html').write_text(source.replace("let ADMIN_SESSION='<?= session ?>';", "let ADMIN_SESSION='';").replace('https://inteamproducties.github.io/premierebeheer/assets/', 'assets/'))
source = source.replace("let ADMIN_SESSION='<?= session ?>';", "let ADMIN_SESSION='';")
config = (root / 'config.js').read_text()
source = source.replace('<script>\n', '<script>\n' + config + '\nwindow.JAMIE_ADMIN_STANDALONE=true;</script>\n<script>\n', 1)
(root / 'beheer-standalone.html').write_text(source)
(root / 'beheer.html').write_text(source)
print('Zelfstandig beheer gegenereerd op de vaste beheerlink en de alternatieve route.')
