"""Builds public/assets/room-menu.json for the guest page (/stay/): breakfast, lunch, dinner and drinks from
menus.negrilfooteprints.com, plus Audrey's Spa and the things guests can ask for. The menu site stays the only
place where dishes and prices change. Run after a change there:  python3 tools/build_room_menu.py
Spa treatments and the requests below come from the hotel passport (Studio facts); change them here."""
import html, json, os, re, subprocess
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'room-menu.json')
src = subprocess.run(['curl', '-fsS', 'https://menus.negrilfooteprints.com/'], capture_output=True, check=True).stdout.decode('utf-8')
text = lambda s: html.unescape(re.sub(r'<[^>]+>', '', s)).strip().replace("'", '’')
MEALS = {  # menu: title, where it comes from, when it can be ordered to the room (Jamaica time)
  'breakfast': ('Breakfast', '07:30', '11:00'), 'lunch': ('Lunch', '11:00', '18:00'),
  'dinner': ('Dinner', '18:00', '22:00'), 'drinks': ('Drinks', '07:30', '22:00')}
menus, n = [], 0
for k, (title, a, b) in MEALS.items():
    sec = re.search(r'<section class="menu" id="m-%s".*?</section>' % k, src, re.S).group(0); secs = []
    for part in re.split(r'<h2>', sec)[1:]:
        head, body = part.split('</h2>', 1); items = []
        for it in re.findall(r'<div class="it">(.*?)(?=<div class="it">|<div class="sides">|</div></div>\s*<div class="blk|</div>\s*</div>\s*</div>|\Z)', body, re.S):
            m = re.search(r'<span class="n">(.*?)</span><span class="dots"></span><span class="p">([\d.]+)</span>', it, re.S)
            if not m: continue
            tags = [t for t in re.findall(r'<span class="tag">(.*?)</span>', m.group(1)) if t in ('V', 'G', 'Veg')]
            d = re.search(r'<div class="d">(.*?)</div>', it, re.S)
            items.append({'n': text(re.sub(r'<span class="tag">.*?</span>', '', m.group(1))), 'p': float(m.group(2)), **({'d': text(d.group(1))} if d else {}), **({'t': tags} if tags else {})}); n += 1
        if items: secs.append({'t': text(re.sub(r'<small>.*?</small>', '', head)), 'items': items})
    menus.append({'k': k, 'title': title, 'from': a, 'to': b, 'sections': secs})
# Audrey's Spa: prices from the official price list (Studio facts, 18 Nov 2026); descriptions and rules from the spa's
# "Treatment Descriptions for FootePrints Website" (sent by Ramoy, 10 Dec 2026). name, minutes, US$, description, hours of notice
D = {
 'Nature Pure Facial': 'A refreshing, nourishing facial that cleanses, exfoliates and hydrates, with a honey-based mask that leaves the skin smooth and soft.',
 'Radiant Glow Facial': 'A brightening facial with Vitamin C and a marine-based mask, for a fresh, even, radiant complexion.',
 'Signature Facial and Back Massage': 'A soothing back massage followed by an in-depth facial, with a hand massage while the facial steams and a foot massage while the mask sets.',
 'Revitalizing Mini Facial': 'A quick facial when time is short: cleansing, light exfoliation, a mask and moisturizing.',
 'Balancing Massage': 'Our signature massage: Swedish massage, elements of deep tissue and warm stones on areas of concern, shaped to your needs.',
 'Deep Tissue Massage': 'Slow, firm pressure for deeper layers of muscle and areas of persistent tension.',
 'Hot Stone Massage': 'Smooth, heated stones in flowing movements to warm and relax tense muscles.',
 'Couples Massage, side by side': 'Side-by-side massages in the same room, with light to medium pressure. Book at least 24 hours ahead.',
 'Reflexology': 'A relaxing foot treatment with specific pressure on different areas of the feet.',
 'Pregnancy Massage': 'A gentle, customized massage for expectant mothers, offered from the second trimester, subject to health and medical clearance where needed.',
 'Express Back Massage': 'A quick massage for the back, shoulders and neck.',
 'Coconut Cocoon': 'Full-body exfoliation and a nourishing body wrap, with a scalp massage while the wrap works. Not suitable with coconut allergies.',
 'Ocean Revitalizer': 'Full-body exfoliation and a nourishing seaweed wrap, finished with a moisturizer. Not suitable with seaweed or marine allergies.',
 'Aloe Mint Soother': 'A cooling treatment with aloe vera and mint to soothe skin after a day in the sun. Not for severe sunburn.',
 'Coffee, Sugar or Salt Scrub': 'A coffee, sugar or salt body scrub that smooths away dry skin. Tell us your choice in the note.',
 'Refresh and Renew': 'A 30-minute back massage followed by a revitalizing mini facial.',
 'Body Scrub and Massage': 'A full-body scrub followed by a soothing massage.'}
SPA = [
  ('Massage', [('Balancing Massage', 60, 130), ('Balancing Massage', 90, 195), ('Balancing Massage', 120, 260), ('Deep Tissue Massage', 60, 150), ('Deep Tissue Massage', 90, 225), ('Deep Tissue Massage', 120, 300),
               ('Hot Stone Massage', 75, 160), ('Couples Massage, side by side', 60, 250, 24), ('Reflexology', 60, 100), ('Pregnancy Massage', 60, 110), ('Express Back Massage', 30, 90)]),
  ('Facials', [('Nature Pure Facial', 60, 100), ('Radiant Glow Facial', 60, 100), ('Signature Facial and Back Massage', 60, 110), ('Revitalizing Mini Facial', 30, 45)]),
  ('Body treatments', [('Coconut Cocoon', 90, 150), ('Ocean Revitalizer', 75, 120), ('Aloe Mint Soother', 60, 100), ('Coffee, Sugar or Salt Scrub', 30, 70)]),
  ('Combinations', [('Refresh and Renew', 60, 90), ('Body Scrub and Massage', 75, 140)])]
ADDONS = [('Scalp massage', 15, 20), ('Foot scrub', 15, 25), ('Foot massage', 20, 30)]
# What a guest can ask for, and the questions each one needs (facts: policies, rooms in detail).
# A field: (key, label, kind, options or None, required). kind: choice | number | date | time | text
WHEN = ['As soon as possible', 'This evening', 'Tomorrow morning']
ASK = [
  ('towels', 'Fresh towels', '', [('how_many', 'How many?', 'number', [1, 6], True), ('when', 'When?', 'choice', WHEN, True)]),
  ('pillows', 'Extra pillows', '', [('how_many', 'How many?', 'number', [1, 4], True), ('when', 'When?', 'choice', WHEN, True)]),
  ('cleaning', 'Room cleaning', '', [('day', 'Which day?', 'choice', ['Today', 'Tomorrow'], True), ('time', 'What time suits you?', 'choice', ['In the morning', 'In the afternoon', 'Now, while I’m out'], True)]),
  ('hairdryer', 'A hair dryer', 'From the front desk.', [('when', 'When?', 'choice', WHEN, True)]),
  ('steamer', 'A clothes steamer', 'From the front desk.', [('when', 'When?', 'choice', WHEN, True)]),
  ('crib', 'A crib for a little one', '', [('when', 'When?', 'choice', WHEN, True)]),
  ('latecheckout', 'Late check-out', 'When the room is free. We’ll confirm it with you.', [('until', 'Until when?', 'choice', ['3 PM · US$60', '6 PM · US$120'], True)]),
  ('transfer', 'Airport transfer', 'Private car to or from Montego Bay airport (MBJ): US$125 one way for up to 4 people. We’ll confirm it with you.',
   [('way', 'Which way?', 'choice', ['To the airport', 'From the airport'], True), ('date', 'Date', 'date', None, True), ('flight_time', 'Flight time', 'time', None, True),
    ('flight', 'Flight number', 'text', None, False), ('people', 'How many people?', 'number', [1, 8], True)]),
  ('other', 'Something else', 'Tell us what you need.', [])]
INFO = [  # the home screen's "Good to know" (Studio facts: dining, policies, weekly life, contacts)
  ('Check-out', 'By 12 PM. A late check-out, when the room is free: US$60 until 3 PM, US$120 until 6 PM.'),
  ('Breakfast', 'Continental breakfast is included with your room, 7:30 – 11 AM at Blushy’s Bar & Grill. Hot dishes are à la carte.'),
  ('Lunch and dinner', 'Lunch 11 AM – 6 PM at Blushy’s Bar & Grill. Dinner 6 – 10 PM at Gatsby’s Restaurant, last seating at 9 PM.'),
  ('Happy hour', 'Every day 4 – 6 PM at Blushy’s Bar & Grill: two for one on selected cocktails, martinis and Red Stripe.'),
  ('Saturday bonfire', 'Every Saturday at 7 PM on the beach.'),
  ('Pool and beach', 'The infinity pool is open 9 AM – 5 PM with a lifeguard. Beach towels with your towel card. Kayaks are complimentary, and you can snorkel straight from the beach.'),
  ('Coffee and tea', 'The coffee and tea station for hotel guests opens at 6:30 AM.'),
  ('Paying', 'The hotel is cashless: cards, Apple Pay and Google Pay.'),
  ('Front desk', 'WhatsApp +1 (855) 822-3591.')]
out = {'menus': menus, 'info': [{'t': a, 'd': b} for a, b in INFO], 'whatsapp': '18558223591', 'spa': [{'t': t, 'items': [{'n': x[0], 'min': x[1], 'p': x[2], 'd': D.get(x[0], ''), **({'notice': x[3]} if len(x) > 3 else {})} for x in l]} for t, l in SPA],
       'addons': [{'n': a, 'min': b, 'p': c} for a, b, c in ADDONS], 'spaNote': 'Please arrive 10 minutes early for a short consultation with your therapist. Wear something comfortable: we provide the linens.',
       'ask': [{'k': k, 'n': a, 'd': d, 'f': [{'k': f[0], 'l': f[1], 't': f[2], 'o': f[3], 'r': f[4]} for f in fs]} for k, a, d, fs in ASK], 'spaHours': ['09:00', '17:00']}
assert n > 60, n
json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':')); print(n, 'items')
