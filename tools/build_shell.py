"""Puts the same top bar, menu and footer on the guest pages (public/daypass, public/table, public/manage).

They copy the multi-page website (branch "full" of the footeprints repository). Run after changing anything here:
    python3 tools/build_shell.py
SITE is where the menu leads. While that website is a preview it points to the preview;
on launch day change it to https://negrilfooteprints.com and run the script again.
"""
import os, re
SITE = 'https://full.footeprints.pages.dev'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')

PAGES = [('/', 'Home', 'Back to the main page'), ('/stay/', 'Stay', 'Rooms by the sea, breakfast included'),
  ('/day-pass/', 'Day Pass', 'Beach, infinity pool and loungers, 9 AM – 5 PM'), ('/dining/', 'Dining', 'Blushy’s on the sand, Gatsby’s for dinner'),
  ('/spa/', 'Spa', 'Audrey’s Spa, open to everyone'), ('/soundscape/', 'Soundscape', 'Music, wellness and food by the sea'),
  ('/celebrations/', 'Celebrations', 'Weddings, birthdays, private dinners'), ('/retreats/', 'Retreats', 'Wellness, corporate and group stays'),
  ('/work-with-us/', 'Work with us', 'Creators, press and careers')]
nav = ''.join(f'<a href="{SITE}{p}"@@{p}@@><span class="n">{n}</span><span class="d">{d}</span></a>' for p, n, d in PAGES)
BOOK = f'<a class="bk" href="{SITE}/stay/#rooms"><span>Book</span><span class="bk-x">&nbsp;a room</span></a>'

TOP = f'''<div class="topbar"><div class="tb-in"><button class="mb" type="button" aria-haspopup="dialog" aria-controls="fp-menu" aria-label="Menu"><i class="ham" aria-hidden="true"><b></b><b></b><b></b></i><span class="mb-l">Menu</span></button><a class="brand" href="{SITE}/"><img src="/img/logo-horiz-ocean.png" alt="Negril FootePrints Hotel" width="152" height="34"></a>{BOOK}</div></div>
<div class="ov" id="fp-menu" role="dialog" aria-modal="true" aria-label="Menu" hidden><div class="ov-top"><button class="x" type="button"><svg viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Close</button><a class="ov-logo" href="{SITE}/"><img src="/img/logo-white.png" alt="Negril FootePrints Hotel" width="118"></a>{BOOK}</div><nav class="ov-nav" aria-label="Pages">{nav}</nav><div class="ov-c"><a href="https://wa.me/18558223591" target="_blank" rel="noopener">WhatsApp +1 855 822-3591</a><a href="tel:+17187850558">Call +1 718 785-0558</a></div></div>'''

IG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.1" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor"/></svg>'
TT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.6 3c.4 2.3 1.8 3.8 4.1 4.1v3.2c-1.5 0-2.9-.4-4.1-1.2v6.4a5.6 5.6 0 1 1-5.6-5.6c.3 0 .6 0 .9.1v3.3a2.4 2.4 0 1 0 1.5 2.2V3h3.2z"/></svg>'
FB = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M13.6 21v-7.6h2.6l.4-3.1h-3V8.4c0-.9.3-1.5 1.5-1.5h1.6V4.1c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.3H7.9v3.1h2.6V21h3.1z"/></svg>'
pill = lambda u, i, t: f'<a class="pill" href="{u}" target="_blank" rel="noopener">{i}<span>{t}</span></a>'
FOOT = f'''<footer><div class="foot"><div class="pills">{pill("https://www.instagram.com/negrilfooteprintshotel/", IG, "Hotel")}{pill("https://www.instagram.com/footeprints_dining/", IG, "Dining")}{pill("https://www.tiktok.com/@negrilfooteprintshotel", TT, "TikTok")}{pill("https://www.facebook.com/footeprintsnegril", FB, "Facebook")}</div><p>Family-owned on Seven Mile Beach since 1985<br>Owned and operated by <span class="nw">Foote Prints on the Sands Hotel Limited</span><br>Norman Manley Boulevard, Negril, Jamaica<br>AAA Three Diamond · All prices in US dollars (USD)</p><img src="/img/logo-white.png" alt="Negril FootePrints Hotel" width="140"><div class="credit"><span>© 2026 Negril FootePrints Hotel. All rights reserved. <a class="nw" href="{SITE}/privacy-policy/">Privacy policy</a></span><span>Website design &amp; development by <a href="https://www.instagram.com/kari_gall_ja/" target="_blank" rel="noopener">Karina Galliamova</a></span></div></div></footer>
<script src="/assets/shell.js"></script>'''

for page, here in (('daypass', '/day-pass/'), ('table', '/dining/'), ('manage', None)):
    f = os.path.join(ROOT, page, 'index.html'); s = open(f, encoding='utf-8').read()
    for name, html in (('TOP', TOP), ('FOOT', FOOT)):
        s, n = re.subn(rf'<!--{name}-->.*?<!--/{name}-->', lambda m: f'<!--{name}-->' + re.sub(r'@@(.*?)@@', lambda x: ' aria-current=page' if x.group(1) == here else '', html) + f'<!--/{name}-->', s, flags=re.S)
        assert n == 1, (page, name, n)
    open(f, 'w', encoding='utf-8').write(s); print('ok', page)
