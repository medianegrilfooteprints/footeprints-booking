"""Puts the same top bar, menu and footer on the guest pages (public/daypass, public/table, public/spa, public/manage).

They copy the multi-page website (branch "full" of the footeprints repository). Run after changing anything here:
    python3 tools/build_shell.py
SITE is where the menu leads. While that website is a preview it points to the preview;
on launch day change it to https://negrilfooteprints.com and run the script again.
"""
import os, re
SITE = 'https://full.footeprints.pages.dev'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public')

PAGES = [('/', 'Home', 'Back to the main page'), ('/stay/', 'Stay', 'Rooms by the sea, breakfast included'),
  ('/all-inclusive/', 'All-Inclusive Plan', 'Optional: meals and drinks for your whole stay'), ('/airport-transfer/', 'Airport transfer', 'Private car from Montego Bay airport'),
  ('/day-pass/', 'Day Pass', 'Beach, infinity pool and loungers · 7 AM – 10 PM'), ('/dining/', 'Dining', 'Blushy’s on the sand, Gatsby’s for dinner'),
  ('/spa/', 'Spa', 'Audrey’s Spa, open to everyone'), ('/soundscape/', 'Soundscape', 'Music, wellness and food by the sea'),
  ('/celebrations/', 'Celebrations', 'Weddings, birthdays, private dinners'), ('/retreats/', 'Retreats', 'Wellness, corporate and group stays'),
  ('/work-with-us/', 'Work with us', 'Creators, press and careers')]
nav = ''.join(f'<a href="{SITE}{p}"@@{p}@@><span class="n">{n}</span><span class="d">{d}</span></a>' for p, n, d in PAGES)
BOOK = f'<a class="bk" href="{SITE}/stay/#rooms"><span>Book</span><span class="bk-x">&nbsp;a room</span></a>'

TOP = f'''<div class="topbar"><div class="tb-in"><button class="mb" type="button" aria-haspopup="dialog" aria-controls="fp-menu" aria-label="Menu"><i class="ham" aria-hidden="true"><b></b><b></b><b></b></i><span class="mb-l">Menu</span></button><a class="brand" href="{SITE}/"><img src="/img/logo-horiz-ocean.png" alt="Negril FootePrints Hotel" width="152" height="34"></a>{BOOK}</div></div>
<div class="ov" id="fp-menu" role="dialog" aria-modal="true" aria-label="Menu" hidden><div class="ov-top"><button class="x" type="button"><svg viewBox="0 0 18 18" fill="none" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Close</button><a class="ov-logo" href="{SITE}/"><img src="/img/logo-white.png" alt="Negril FootePrints Hotel" width="118"></a>{BOOK}</div><nav class="ov-nav" aria-label="Pages">{nav}</nav><div class="ov-c"><a href="https://wa.me/18558223591" target="_blank" rel="noopener">WhatsApp +1 (855) 822-3591</a><a href="tel:+17187850558">Call +1 (718) 785-0558</a></div></div>
<div class="backbar"><div><a href="{SITE}%%BACK%%"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>Back to the hotel site</a></div></div>'''

# The website's footer B (design_sitewide.py, 17 Dec 2026): the same markup, with full addresses because this is another domain.
IG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.2 6.8h.01"/></svg>'
TT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4v10.5a3.5 3.5 0 1 1-3.5-3.5M14 4c.4 2.6 2 4.2 4.5 4.5"/></svg>'
FB = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 21v-8h3l.5-3.5H14V7.5c0-1 .5-1.5 1.6-1.5h1.9V3h-2.6C12.5 3 11 4.5 11 7v2.5H8V13h3v8"/></svg>'
pill = lambda u, i, t, e: f'<a class="dsw-f-pill" href="{u}" target="_blank" rel="noopener" data-umami-event="{e}">{i}<span>{t}</span></a>'
FNAV = [('/stay/', 'Stay', 'stay'), ('/all-inclusive/', 'All-Inclusive Plan', 'allinclusive'), ('/airport-transfer/', 'Airport transfer', 'transfer'), ('/day-pass/', 'Day Pass', 'daypass'),
  ('/dining/', 'Dining', 'dining'), ('/spa/', 'Spa', 'spa'), ('/soundscape/', 'Soundscape', 'soundscape'), ('/celebrations/', 'Celebrations', 'events'), ('/retreats/', 'Retreats', 'retreats'), ('/work-with-us/', 'Work with us', 'work')]
fnav = ''.join(f'<a href="{SITE}{p}" data-umami-event="footer-{e}">{n}</a>' for p, n, e in FNAV)
FOOT = f'''<footer><div class="dsw-f"><a class="dsw-f-logo" href="{SITE}/" data-umami-event="footer-home"><img src="/img/logo-white.png" alt="Negril FootePrints Hotel — home" width="210" height="109" loading="lazy" decoding="async"></a><p class="dsw-f-fam">Family-owned on Seven Mile Beach since 1985</p><p class="dsw-f-aaa"><svg viewBox="0 0 40 14" aria-hidden="true"><path d="M7 1l5 6-5 6-5-6zM20 1l5 6-5 6-5-6zM33 1l5 6-5 6-5-6z"/></svg><span>AAA Three Diamond</span></p><nav class="dsw-f-nav" aria-label="Sections of the site">{fnav}</nav><div class="dsw-f-contact"><p class="dsw-f-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg><span>Norman Manley Boulevard, Negril, Jamaica</span></p><a class="dsw-f-ic" href="mailto:reservations@negrilfooteprints.com" data-umami-event="footer-email"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/></svg><span>reservations@negrilfooteprints.com</span></a><a class="dsw-f-ic r2-tel" href="tel:+18766010028" data-umami-event="footer-phone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.5h2.7l1.4 4-1.9 1.4a12 12 0 0 0 6.3 6.3l1.4-1.9 4 1.4v2.7a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z"/></svg><span>+1 (876) 601-0028</span></a><a class="dsw-f-btn" href="{SITE}/stay/#rooms" data-umami-event="footer-book">Book a room <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a></div><div class="dsw-f-soc">{pill("https://www.instagram.com/negrilfooteprintshotel/", IG, "Instagram · Hotel", "ig-hotel")}{pill("https://www.instagram.com/footeprints_dining/", IG, "Instagram · Dining", "ig-dining")}{pill("https://www.tiktok.com/@negrilfooteprintshotel", TT, "TikTok", "tiktok")}{pill("https://www.facebook.com/footeprintsnegril", FB, "Facebook", "facebook")}</div><div class="dsw-f-legal"><p><span>Owned and operated by <span class="dsw-nw">Foote Prints on the Sands Hotel Limited</span></span><i aria-hidden="true"> · </i><span>All prices in US dollars (USD)</span></p><p><span>© 2026 Negril FootePrints Hotel. All rights reserved.</span> <span><a href="{SITE}/privacy-policy/" data-umami-event="footer-privacy">Privacy policy</a></span><i aria-hidden="true"> · </i><span>Website design &amp; development by <a href="https://www.instagram.com/kari_gall_ja/" target="_blank" rel="noopener" data-umami-event="credit-karina">Karina Galliamova</a></span></p></div></div></footer>
<script src="/assets/shell.js"></script>'''

# back = where "Back to the hotel site" leads from that page
for page, here, back in (('daypass', '/day-pass/', '/day-pass/'), ('table', '/dining/', '/dining/'), ('spa', '/spa/', '/spa/'), ('manage', None, '/')):
    f = os.path.join(ROOT, page, 'index.html'); s = open(f, encoding='utf-8').read()
    for name, html in (('TOP', TOP), ('FOOT', FOOT)):
        s, n = re.subn(rf'<!--{name}-->.*?<!--/{name}-->', lambda m: f'<!--{name}-->' + re.sub(r'@@(.*?)@@', lambda x: ' aria-current=page' if x.group(1) == here else '', html).replace('%%BACK%%', back) + f'<!--/{name}-->', s, flags=re.S)
        assert n == 1, (page, name, n)
    # links to the website inside the page itself: <a href="…" data-site="/privacy-policy/">
    s = re.sub(r'href="[^"]*" data-site="([^"]+)"', lambda m: f'href="{SITE}{m.group(1)}" data-site="{m.group(1)}"', s)
    open(f, 'w', encoding='utf-8').write(s); print('ok', page)
