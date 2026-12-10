"""Copies Gatsby's dinner menu from menus.negrilfooteprints.com into public/table/index.html.

The menu site stays the only place where dishes and prices change. Run after a change there:
    python3 tools/build_menu.py
"""
import html, os, re, subprocess
PAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'table', 'index.html')
src = subprocess.run(['curl', '-fsS', 'https://menus.negrilfooteprints.com/'], capture_output=True, check=True).stdout.decode('utf-8')
dinner = re.search(r'<section class="menu" id="m-dinner".*?</section>', src, re.S).group(0)
text = lambda s: html.escape(html.unescape(re.sub(r'<[^>]+>', '', s)).strip(), quote=False).replace("'", '’')
out, count = [], 0
for part in re.split(r'<h2>', dinner)[1:]:
    title, body = part.split('</h2>', 1)
    out.append(f'<h3>{text(title)}</h3>')
    for it in re.findall(r'<div class="it">(.*?)(?=<div class="it">|<div class="sides">|</div></div>\s*<div class="blk|\Z)', body, re.S):
        name = re.search(r'<span class="n">(.*?)</span><span class="dots">', it, re.S).group(1)
        tags = ''.join(f'<em>{t}</em>' for t in re.findall(r'<span class="tag">(.*?)</span>', name))
        name = re.sub(r'<span class="tag">.*?</span>', '', name); price = re.search(r'<span class="p">(.*?)</span>', it).group(1)
        d = re.search(r'<div class="d">(.*?)</div>', it, re.S)
        out.append(f'<div class="it"><div class="r"><span>{text(name)}{tags}</span><span>${text(price)}</span></div>' + (f'<div class="d">{text(d.group(1))}</div>' if d else '') + '</div>'); count += 1
    sides = re.search(r'<div class="sides">(.*?)</div>', body, re.S)
    if sides: out.append('<p class="d" style="margin:0">' + ', '.join(text(x) for x in re.findall(r'<span[^>]*>(.*?)</span>', sides.group(1), re.S)) + '</p>')
out.append('<p class="hint" style="margin:22px 0 0">V vegan · G gluten-free. Prices in US dollars, plus 10% government tax and 15% service charge. <a href="https://menus.negrilfooteprints.com/" target="_blank" rel="noopener">All our menus</a></p>')
assert count > 20, count
s = open(PAGE, encoding='utf-8').read()
s, n = re.subn(r'<!--MENU-->.*?<!--/MENU-->', lambda m: '<!--MENU-->' + ''.join(out) + '<!--/MENU-->', s, flags=re.S); assert n == 1
open(PAGE, 'w', encoding='utf-8').write(s); print(count, 'dishes')
