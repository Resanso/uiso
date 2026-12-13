# Generates a set of clearly-labelled PLACEHOLDER figure silhouettes (separate transparent SVGs) for the
# formasi hero. Replace with real photos/cut-outs of PNS staff before production.
import os
OUT = os.path.join(os.path.dirname(__file__), '..', 'projects', 'assets', 'pns')
os.makedirs(OUT, exist_ok=True)
KHAKI, KHAKI_D, SLATE = '#B7A27C', '#8F7C58', '#3B3F47'
KORPRI, KORPRI_D = '#2D5BA6', '#1F447F'
figures = [
  # id, skin, hair/hijab, outfit, bottom, hijab?, height scale, skirt?
  ('01', '#C68B62', '#2B2622', 'khaki', SLATE, False, 1.00, False),
  ('02', '#A9714B', '#E7DCCB', 'khaki', KHAKI_D, True, 0.95, True),
  ('03', '#8E5B3C', '#1E1B19', 'korpri', SLATE, False, 1.03, False),
  ('04', '#D1A07A', '#3A5A78', 'korpri', SLATE, True, 0.94, True),
  ('05', '#B67E57', '#8D8A86', 'khaki', SLATE, False, 0.99, False),
  ('06', '#9C6545', '#6B4E3D', 'khaki', KHAKI_D, True, 0.96, True),
]
def svg(fid, skin, hair, outfit, bottom, hijab, s, skirt):
    W, H = 240, 600
    top = 600 - 560 * s
    cx = W / 2
    head_r = 34 * s
    hy = top + head_r + 6
    shirt = KHAKI if outfit == 'khaki' else KORPRI
    shirt_d = KHAKI_D if outfit == 'khaki' else KORPRI_D
    sh_y = hy + head_r + 14 * s
    body_h = 210 * s
    leg_y = sh_y + body_h
    parts = []
    # pattern for batik korpri
    parts.append(f'<defs><pattern id="b{fid}" width="18" height="18" patternUnits="userSpaceOnUse"><rect width="18" height="18" fill="{KORPRI}"/><path d="M0 9h18M9 0v18" stroke="{KORPRI_D}" stroke-width="1.2" opacity=".55"/><circle cx="9" cy="9" r="3" fill="none" stroke="#9DB7E0" stroke-width="1" opacity=".55"/></pattern></defs>')
    fill_shirt = f'url(#b{fid})' if outfit == 'korpri' else shirt
    # legs / skirt
    if skirt:
        parts.append(f'<path d="M{cx-50*s} {leg_y-6} L{cx+50*s} {leg_y-6} L{cx+58*s} {600-18} L{cx-58*s} {600-18} Z" fill="{bottom}"/>')
    else:
        parts.append(f'<rect x="{cx-44*s}" y="{leg_y-6}" width="{40*s}" height="{600-18-leg_y+6}" rx="10" fill="{bottom}"/>')
        parts.append(f'<rect x="{cx+4*s}" y="{leg_y-6}" width="{40*s}" height="{600-18-leg_y+6}" rx="10" fill="{bottom}"/>')
    # shoes
    parts.append(f'<rect x="{cx-50*s}" y="{600-24}" width="{44*s}" height="18" rx="9" fill="#1F1D1B"/><rect x="{cx+6*s}" y="{600-24}" width="{44*s}" height="18" rx="9" fill="#1F1D1B"/>')
    # torso + arms
    parts.append(f'<path d="M{cx-62*s} {sh_y+22*s} Q{cx-62*s} {sh_y} {cx-36*s} {sh_y} L{cx+36*s} {sh_y} Q{cx+62*s} {sh_y} {cx+62*s} {sh_y+22*s} L{cx+56*s} {leg_y+4} L{cx-56*s} {leg_y+4} Z" fill="{fill_shirt}"/>')
    parts.append(f'<rect x="{cx-80*s}" y="{sh_y+14*s}" width="{24*s}" height="{170*s}" rx="{12*s}" fill="{fill_shirt}"/><rect x="{cx+56*s}" y="{sh_y+14*s}" width="{24*s}" height="{170*s}" rx="{12*s}" fill="{fill_shirt}"/>')
    parts.append(f'<circle cx="{cx-68*s}" cy="{sh_y+192*s}" r="{12*s}" fill="{skin}"/><circle cx="{cx+68*s}" cy="{sh_y+192*s}" r="{12*s}" fill="{skin}"/>')
    if outfit == 'khaki':
        # placket, pockets, name tag
        parts.append(f'<path d="M{cx} {sh_y+4} L{cx} {leg_y}" stroke="{shirt_d}" stroke-width="2"/>')
        parts.append(f'<rect x="{cx-44*s}" y="{sh_y+46*s}" width="{30*s}" height="{24*s}" rx="3" fill="none" stroke="{shirt_d}" stroke-width="2"/><rect x="{cx+14*s}" y="{sh_y+46*s}" width="{30*s}" height="{24*s}" rx="3" fill="none" stroke="{shirt_d}" stroke-width="2"/>')
        parts.append(f'<rect x="{cx+16*s}" y="{sh_y+30*s}" width="{26*s}" height="{8*s}" rx="2" fill="#1F1D1B" opacity=".75"/>')
        parts.append(f'<path d="M{cx-62*s} {sh_y+16*s} L{cx-40*s} {sh_y+6*s} M{cx+62*s} {sh_y+16*s} L{cx+40*s} {sh_y+6*s}" stroke="{shirt_d}" stroke-width="5" stroke-linecap="round"/>')
    # neck + head
    parts.append(f'<rect x="{cx-12*s}" y="{hy+head_r-8}" width="{24*s}" height="{22*s}" rx="6" fill="{skin}"/>')
    if hijab:
        parts.append(f'<path d="M{cx-head_r-10} {hy+4} Q{cx-head_r-12} {hy-head_r-12} {cx} {hy-head_r-12} Q{cx+head_r+12} {hy-head_r-12} {cx+head_r+10} {hy+4} L{cx+head_r+24*s} {sh_y+40*s} Q{cx} {sh_y+62*s} {cx-head_r-24*s} {sh_y+40*s} Z" fill="{hair}"/>')
        parts.append(f'<ellipse cx="{cx}" cy="{hy+2}" rx="{head_r*0.72}" ry="{head_r*0.86}" fill="{skin}"/>')
    else:
        parts.append(f'<circle cx="{cx}" cy="{hy}" r="{head_r}" fill="{skin}"/>')
        parts.append(f'<path d="M{cx-head_r} {hy-2} Q{cx-head_r} {hy-head_r-8} {cx} {hy-head_r-8} Q{cx+head_r} {hy-head_r-8} {cx+head_r} {hy-2} Q{cx+head_r*0.4} {hy-head_r*0.55} {cx-head_r} {hy-2} Z" fill="{hair}"/>')
    body = ''.join(parts)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}"><title>Placeholder figur PNS {fid} (ganti dengan foto asli)</title>{body}</svg>'
for f in figures:
    with open(os.path.join(OUT, f'pns-placeholder-{f[0]}.svg'), 'w') as fh:
        fh.write(svg(*f))
print('ok', len(figures))
