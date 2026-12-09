"""Writes emails/daypass.html: the guest email for Formspark's autoresponder (Handlebars, code mode).

One template for every Day Pass email. The service sends a field only when it applies:
moved (new date), cancelled, reminder (the evening before). Paste the file into the autoresponder of
both forms, "Day Pass bookings" and "Day Pass reminders"; the subject lines are in emails/subjects.txt.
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
good = ''.join([li('Arrive any time from 9 AM and give your name at the front desk.'), li('Pay by card on the day. The property is cashless.'),
                li('The Day Pass goes ahead rain or shine.'),
                li('Food and drinks are extra. Order from Blushy’s Bar &amp; Grill and they’re brought to your lounger.')])
A = 'style="color:#0C4A3F;font-weight:600;text-decoration:underline;"'
html = f'''<div style="display:none;max-height:0;overflow:hidden;">{{{{data.date}}}} &middot; {{{{data.guests}}}}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EFEBE3;"><tr><td align="center" style="padding:24px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;">
<tr><td align="center" style="background:#0F3D44;padding:22px 24px;"><img src="{IMG}logo-white.png" width="140" alt="Negril FootePrints Hotel" style="display:block;width:140px;height:auto;border:0;color:#FFFFFF;font:600 16px {SANS};"></td></tr>
<tr><td style="background:#0F3D44;"><img src="{IMG}email-daypass.jpg" width="600" alt="The infinity pool, the Skywalk and the sea" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>
<tr><td style="padding:34px 28px 8px;">
<p style="margin:0 0 10px;font:600 12px/1.4 {SANS};letter-spacing:.18em;text-transform:uppercase;color:#0C4A3F;">Day Pass</p>
<h1 style="margin:0 0 20px;font:400 30px/1.2 {SERIF};color:#16343A;">{title}</h1>
{p('Hello {{data.first_name}},')}
{intro}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 26px;">{details}</table>
{{{{#if data.cancelled}}}}{btn('{{data.book_again}}', 'Book another day')}{{{{else}}}}
<p style="margin:0 0 6px;font:400 20px/1.3 {SERIF};color:#16343A;">Good to know</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;">{good}</table>
{p('Plans changed? You can move or cancel your Day Pass yourself until one hour before 9 AM on the day.')}
{btn('{{data.manage}}', 'Change the date or cancel')}{{{{/if}}}}
{p(f'Questions? Reply to this email or WhatsApp us on <a href="https://wa.me/18558223591" {A}><span style="white-space:nowrap;">+1 (855) 822-3591</span></a>.')}
{p('Warm regards,<br><strong>The team at Negril FootePrints Hotel</strong>', '0 0 30px')}
</td></tr>
<tr><td align="center" style="background:#0A2C32;padding:24px;">
<p style="margin:0;font:600 14px/1.6 {SANS};color:#FFFFFF;">Negril FootePrints Hotel</p>
<p style="margin:0 0 10px;font:400 13px/1.6 {SANS};color:#CFDBDC;">Norman Manley Boulevard, Seven Mile Beach, Negril, Jamaica</p>
<p style="margin:0;font:600 13px/1.6 {SANS};"><a href="https://www.instagram.com/negrilfooteprintshotel/" style="color:#7DD3BC;text-decoration:underline;">@negrilfooteprintshotel</a></p>
</td></tr></table></td></tr></table>
'''
os.makedirs(OUT, exist_ok=True)
open(os.path.join(OUT, 'daypass.html'), 'w', encoding='utf-8').write(html)
open(os.path.join(OUT, 'subjects.txt'), 'w', encoding='utf-8').write(
  'Day Pass bookings:\n{{#if data.cancelled}}Your Day Pass is cancelled{{else}}{{#if data.moved}}Your Day Pass has a new date: {{data.date}}{{else}}Your Day Pass is booked: {{data.date}}{{/if}}{{/if}}\n\n'
  'Day Pass reminders:\nSee you tomorrow at Negril FootePrints Hotel\n')
print(len(html), 'characters')
