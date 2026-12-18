"""Writes emails/daypass.html, emails/table.html, emails/stay.html and emails/spa.html: the guest emails for Formspark's autoresponder (Handlebars, code mode).

One template for every Day Pass email. The service sends a field only when it applies:
moved (new date), cancelled, reminder (the evening before). Paste the file into the autoresponder of
both Day Pass forms, "Your Day Pass" and "Your Day Pass tomorrow"; the subject lines are in emails/subjects.txt.
spa.html goes into the form "Your treatment" (var FS_SPA): booked, moved, reminder, cancelled, and request (a treatment for two, which the team confirms).
table.html goes into the form "Your table": booked, moved, reminder, cancelled, group (a request for 6 or more) and waitlist (a special evening that isn't open yet).
"""
import os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'emails')
IMG = 'https://footeprints-booking.media-negrilfooteprints.workers.dev/img/'
SANS = "Figtree,Helvetica,Arial,sans-serif"; SERIF = "Fraunces,Georgia,'Times New Roman',serif"
def p(t, m='0 0 16px'): return f'<p style="margin:{m};font:400 16px/1.6 {SANS};color:#16343A;">{t}</p>'
def row(k, v): return (f'<tr><td style="padding:10px 0;border-top:1px solid #DDD6C9;font:600 13px/1.4 {SANS};color:#4A5F63;width:36%;vertical-align:top;">{k}</td>'
                       f'<td style="padding:10px 0 10px 12px;border-top:1px solid #DDD6C9;font:500 15px/1.45 {SANS};color:#16343A;vertical-align:top;">{v}</td></tr>')
def li(t): return f'<tr><td style="padding:5px 10px 5px 0;vertical-align:top;font:600 16px/1.5 {SANS};color:#0C4A3F;">&bull;</td><td style="padding:5px 0;font:400 15px/1.55 {SANS};color:#4A5F63;">{t}</td></tr>'
def btn(href, t): return (f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 26px;"><tr><td style="background:#7DD3BC;border-radius:28px;">'
                          f'<a href="{href}" style="display:inline-block;padding:15px 28px;font:600 16px/1.2 {SANS};color:#0A2C32;text-decoration:none;">{t}</a></td></tr></table>')
def pick(new, moved, reminder, cancelled):
    return '{{#if data.cancelled}}' + cancelled + '{{else}}{{#if data.reminder}}' + reminder + '{{else}}{{#if data.moved}}' + moved + '{{else}}' + new + '{{/if}}{{/if}}{{/if}}'

title = pick('Your Day Pass is booked', 'Your Day Pass has a new date', 'See you tomorrow', 'Your Day Pass is cancelled')
intro = pick(p('Your day on Seven Mile Beach is reserved, and we look forward to welcoming you.'),
             p('Your Day Pass has moved to the date below. We look forward to welcoming you.'),
             p('A quick note before your day on Seven Mile Beach. Everything you need is below.'),
             p('Your Day Pass below has been cancelled. Nothing was charged online, so there is nothing to refund.') + p('If you’d like to come another day, you’re always welcome.'))
details = ''.join([row('Booking', '{{data.booking}}'), row('Name', '{{data.name}}'), row('Date', '{{data.date}}'), row('Hours', '{{data.hours}}'),
                   row('Guests', '{{data.guests}}'), '{{#unless data.cancelled}}' + row('To pay at the hotel', '{{data.pay_at_hotel}}') + '{{/unless}}'])
good = ''.join([li('Arrive any time from 7 AM and give your name at the front desk. Your Day Pass runs until 10 PM.'), li('The infinity pool is open 9 AM – 5 PM, with a lifeguard on duty.'), li('Pay by card on the day. The property is cashless.'),
                li('The Day Pass goes ahead rain or shine.'),
                li('Food and drinks are extra. Order from Blushy’s Bar &amp; Grill and they’re brought to your lounger.')])
A = 'style="color:#0C4A3F;font-weight:600;text-decoration:underline;"'
def good_list(items): return (f'<p style="margin:0 0 6px;font:400 20px/1.3 {SERIF};color:#16343A;">Good to know</p>'
                              f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">{items}</table>')
def page(img, alt, eyebrow, title, intro, details, rest, pre='{{data.date}} &middot; {{data.guests}}'):
    return f'''<div style="display:none;max-height:0;overflow:hidden;">{pre}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EFEBE3;"><tr><td align="center" style="padding:24px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;">
<tr><td align="center" style="background:#0F3D44;padding:22px 24px;"><img src="{IMG}logo-white.png" width="140" alt="Negril FootePrints Hotel" style="display:block;width:140px;height:auto;border:0;color:#FFFFFF;font:600 16px {SANS};"></td></tr>
<tr><td style="background:#0F3D44;"><img src="{IMG}{img}" width="600" alt="{alt}" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>
<tr><td style="padding:34px 28px 8px;">
<p style="margin:0 0 10px;font:600 12px/1.4 {SANS};letter-spacing:.18em;text-transform:uppercase;color:#0C4A3F;">{eyebrow}</p>
<h1 style="margin:0 0 20px;font:400 30px/1.2 {SERIF};color:#16343A;">{title}</h1>
{p('Hello {{data.first_name}},')}
{intro}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 26px;">{details}</table>
{rest}
{p(f'Questions? Reply to this email or WhatsApp us on <a href="https://wa.me/18558223591" {A}><span style="white-space:nowrap;">+1 (855) 822-3591</span></a>.')}
{p('Warm regards,<br><strong>The team at Negril FootePrints Hotel</strong>', '0 0 30px')}
</td></tr>
<tr><td align="center" style="background:#0A2C32;padding:24px;">
<p style="margin:0;font:600 14px/1.6 {SANS};color:#FFFFFF;">Negril FootePrints Hotel</p>
<p style="margin:0 0 10px;font:400 13px/1.6 {SANS};color:#CFDBDC;">Norman Manley Boulevard, Seven Mile Beach, Negril, Jamaica</p>
<p style="margin:0;font:600 13px/1.6 {SANS};"><a href="https://www.instagram.com/negrilfooteprintshotel/" style="color:#7DD3BC;text-decoration:underline;">@negrilfooteprintshotel</a></p>
</td></tr></table></td></tr></table>
'''

daypass = page('email-daypass.jpg', 'The infinity pool, the Skywalk and the sea', 'Day Pass', title, intro, details,
    '{{#if data.cancelled}}' + btn('{{data.book_again}}', 'Book another day') + '{{else}}' + good_list(good)
    + p('Plans changed? You can move or cancel your Day Pass yourself until 8 AM on the day.') + btn('{{data.manage}}', 'Change the date or cancel') + '{{/if}}')

# ---------- tables ----------
def group(yes, no): return '{{#if data.group}}' + yes + '{{else}}' + no + '{{/if}}'
t_title = group('We have your request', pick('Your table is booked', 'Your table has a new time', 'See you tomorrow', 'Your table is cancelled'))
t_intro = group(p('Thank you for choosing us for your group. Your table isn’t confirmed yet: we’ll reply by email to confirm it and explain how to pay the deposit.'),
    pick(p('Your table is reserved, and we look forward to welcoming you for dinner.'), p('Your table has moved to the time below. We look forward to welcoming you.'),
         p('A quick note before dinner tomorrow. Everything you need is below.'), p('Your table below has been cancelled. If you’d like to come another evening, you’re always welcome.')))
t_details = ''.join(['{{#if data.booking}}' + row('Booking', '{{data.booking}}') + '{{/if}}', row('Name', '{{data.name}}'), '{{#if data.evening}}' + row('Evening', '{{data.evening}}') + '{{/if}}', row('Date', '{{data.date}}'), row('Time', '{{data.time}}'), row('Guests', '{{data.guests}}'),
    '{{#if data.where}}' + row('Where', '{{data.where}}') + '{{/if}}', '{{#if data.seating}}' + row('Seating', '{{data.seating}}') + '{{/if}}', '{{#if data.menu}}' + row('Menu', '{{data.menu}}') + '{{/if}}'])
t_good = '{{#if data.group}}' + li('Groups of 6 or more pay a $100 non-refundable deposit.') + '{{else}}' + li('We hold your table for 15 minutes.') + '{{#unless data.evening}}' + li('Your table is yours for two hours.') + '{{/unless}}' + '{{/if}}'
t_good += '{{#if data.gatsbys}}' + li('The dress code is resort casual: no swimwear, cover-ups or bare feet.') + '{{/if}}' + li('The property is cashless: please pay by card.')
t_rest = ('{{#if data.cancelled}}' + btn('{{data.book_again}}', 'Book another table') + '{{else}}' + good_list(t_good)
    + '{{#unless data.group}}' + p('Plans changed? You can change the time or cancel yourself until two hours before.') + btn('{{data.manage}}', 'Change the time or cancel') + '{{/unless}}{{/if}}')
def wait(yes, no): return '{{#if data.waitlist}}' + yes + '{{else}}' + no + '{{/if}}'
t_title = wait('You’re on our list', t_title)
t_intro = wait(p('Thank you for your request. Bookings for this evening aren’t open yet. We’ll write to you as soon as they are, so you can reserve your table.'), t_intro)
t_rest = '{{#unless data.waitlist}}' + t_rest + '{{/unless}}'
table = page('email-table.jpg', 'The dining room at Gatsby’s Restaurant', 'Dinner', t_title, t_intro, t_details, t_rest)

# ---------- the welcome email at check-in: the guest's own page for the stay ----------
s_intro = p('Your room is ready, and so is your own page for the stay. Order food and drinks to your room, book a treatment at Audrey’s Spa, or ask us for anything, all from your phone.')
s_details = ''.join([row('Room', '{{data.room}}'), row('Check-out', '{{data.depart}}'), row('Your code', '<strong style="letter-spacing:3px;">{{data.code}}</strong>')])
s_good = li('Everything goes on your room bill: you sign the check when it arrives.') + li('You can order now, or choose a time for later.') + li('The page stays open until check-out.')
s_rest = btn('{{data.link}}', 'Open my page') + p('Or open <a href="{{data.site}}" ' + A + '>{{data.site}}</a> and enter your room number and code.') + good_list(s_good)
stay = page('email-daypass.jpg', 'The infinity pool, the Skywalk and the sea', 'Your stay', 'Welcome, {{data.first_name}}', s_intro, s_details, s_rest)

# ---------- Audrey's Spa: a treatment booked on the website (/spa/) ----------
def ask(yes, no): return '{{#if data.request}}' + yes + '{{else}}' + no + '{{/if}}'
a_title = ask('We have your request', pick('Your treatment is booked', 'Your treatment has a new time', 'See you tomorrow', 'Your treatment is cancelled'))
a_intro = ask(p('Thank you for choosing Audrey’s Spa. Your time isn’t confirmed yet: we’ll reply by email to confirm it.'),
    pick(p('Your time at Audrey’s Spa is reserved, and we look forward to welcoming you.'), p('Your treatment has moved to the time below. We look forward to welcoming you.'),
         p('A quick note before your treatment tomorrow. Everything you need is below.'), p('Your treatment below has been cancelled. Nothing was charged online, so there is nothing to refund.') + p('If you’d like to come another day, you’re always welcome.')))
a_details = ''.join(['{{#if data.booking}}' + row('Booking', '{{data.booking}}') + '{{/if}}', row('Name', '{{data.name}}'), row('Treatment', '{{data.treatment}}'), '{{#if data.addons}}' + row('Added', '{{data.addons}}') + '{{/if}}',
    row('Date', '{{data.date}}'), ask(row('Preferred time', 'From {{data.time}}'), row('Time', '{{data.time}}')), '{{#unless data.cancelled}}' + row('To pay at the spa', '{{data.pay_at_spa}}') + '{{/unless}}'])
a_good = ''.join([li('Please arrive 10 minutes early for a short consultation with your therapist.'), li('Wear something comfortable: we provide the linens.'), li('You pay at the spa, by card. The property is cashless.'),
    li('If you arrive late, your treatment may be shortened so the next guest starts on time.')])
a_rest = ('{{#if data.cancelled}}' + btn('{{data.book_again}}', 'Book another treatment') + '{{else}}' + good_list(a_good)
    + '{{#unless data.request}}' + p('Plans changed? You can change the time or cancel yourself.') + btn('{{data.manage}}', 'Change the time or cancel') + '{{/unless}}{{/if}}')
spa = page('email-spa.jpg', 'The treatment room at Audrey’s Spa', 'Audrey’s Spa', a_title, a_intro, a_details, a_rest, '{{data.treatment}} &middot; {{data.date}}')

os.makedirs(OUT, exist_ok=True)
for name, html in (('daypass', daypass), ('table', table), ('stay', stay), ('spa', spa)):
    open(os.path.join(OUT, name + '.html'), 'w', encoding='utf-8').write(html); print(name, len(html), 'characters')
open(os.path.join(OUT, 'subjects.txt'), 'w', encoding='utf-8').write('Subject of every guest email (the service writes the text):\n{{data.update}}\n')
