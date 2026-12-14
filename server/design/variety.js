// Page-level visual checks the token/anti-slop rules miss: section variety and rhythm, visual peaks,
// "show, don't explain", placeholder mockups, real imagery, a complete selling page, photo credits and the
// monochrome reflex. Pure: works on the document plus measured bounds (server/layout.js measure).
import { cleanCreator } from './assets.js';
import { resolveValue } from '../../shared/doc.js';
import { chroma } from './color.js';

export const GROUP = 'Variasi & visual';
const PLACEHOLDER_ICONS = new Set(['image', 'image-plus', 'images', 'camera', 'photo', 'picture', 'image-off', 'film', 'file-image', 'gallery-horizontal', 'gallery-vertical']);
const PLACEHOLDER_TEXT = /placeholder|gambar (di ?sini|produk|ilustrasi)|foto (di ?sini|produk|tim)|screenshot (di ?sini|produk)|\[(gambar|foto|image)\]|image here/i;
const MONO = /mono|code|courier|menlo|consolas/i;

const hasImageFill = (n) => [].concat(n.fill || []).some((f) => f && typeof f === 'object' && f.type === 'image');
const area = (b) => (b ? Math.max(0, b.width) * Math.max(0, b.height) : 0);

function kids(n) {
  return n.type === 'ref' ? [] : n.children || [];
}

/** The page's sections: children of the screen frame (through single wrappers), skipping thin strips. */
export function pageSections(top, bounds) {
  let root = top;
  while (kids(root).length === 1 && kids(kids(root)[0]).length > 1) root = kids(root)[0];
  return kids(root).filter((c) => c.visible !== false && bounds[c.id] && bounds[c.id].height >= 40);
}

/** Shape of one section: kind + numbers used by the checks. */
export function sectionShape(sec, bounds, doc) {
  const R = (v) => resolveValue(doc, v, 'light');
  const sb = bounds[sec.id];
  const secArea = Math.max(1, area(sb));
  let visual = 0;
  let images = 0;
  let rows = 0;
  let mono = 0;
  let cols = 1;
  let placeholders = [];
  const walk = (n, depth, inIllus) => {
    const b = bounds[n.id];
    const isVisual = n.type === 'image' || hasImageFill(n) || (n.illustration && depth > 0) || ((n.type === 'path' || n.type === 'vector') && area(b) >= 4000);
    if (isVisual && b) {
      visual += area(b);
      if ((n.type === 'image' || hasImageFill(n)) && area(b) >= 40000) images++;
      if (n.illustration) {
        // a product visual: look inside only for placeholder boxes (an image icon in an empty box)
        const inner = (m) => {
          for (const c of kids(m)) {
            if ((c.type === 'image' || hasImageFill(c)) && area(bounds[c.id]) >= 40000) images++;
            if (c.type === 'frame' && !hasImageFill(c) && area(bounds[c.id]) >= 120 * 80 && kids(c).length <= 2 && kids(c).some((k) => k.type === 'icon' && PLACEHOLDER_ICONS.has(k.name))) placeholders.push(c.id);
            else if (c.type === 'text' && PLACEHOLDER_TEXT.test(String(c.content || ''))) placeholders.push(c.id);
            else inner(c);
          }
        };
        inner(n);
      }
      return;
    }
    if (n.type === 'icon' && PLACEHOLDER_ICONS.has(n.name)) {
      // an image icon alone in a big empty box = a photo placeholder
      return;
    }
    if (n.type === 'text') {
      const fam = String(R(n.fontFamily) || '');
      if (MONO.test(fam)) mono += Math.max(1, String(n.content || '').split('\n').length);
      if (PLACEHOLDER_TEXT.test(String(n.content || ''))) placeholders.push(n.id);
      return;
    }
    const ch = kids(n);
    if (n.layout === 'horizontal') {
      const texts = ch.filter((c) => c.type === 'text' || (c.type === 'frame' && kids(c).length === 1 && kids(c)[0].type === 'text')).length;
      if (texts >= 3 && !inIllus) rows++;
      const wide = ch.filter((c) => c.type !== 'text' && c.type !== 'icon' && (bounds[c.id]?.width || 0) >= 120 && (bounds[c.id]?.height || 0) >= 80).length;
      if (depth <= 4) cols = Math.max(cols, wide);
    }
    // a big empty box holding only an image-ish icon
    if (n.type === 'frame' && !hasImageFill(n) && area(b) >= 120 * 80 && ch.length <= 2 && ch.some((c) => c.type === 'icon' && PLACEHOLDER_ICONS.has(c.name))) placeholders.push(n.id);
    for (const c of ch) walk(c, depth + 1, inIllus || !!n.illustration);
  };
  walk(sec, 0, false);
  const share = Math.min(1, visual / secArea);
  let kind;
  if (rows >= 4 && share < 0.3) kind = 'tabel';
  else if (mono >= 6 && share < 0.3) kind = 'kode';
  else if (share >= 0.45) kind = 'visual-besar';
  else if (share >= 0.18 && cols <= 2) kind = 'split-visual';
  else if (cols >= 3) kind = `grid-${Math.min(cols, 4)}`;
  else if (cols === 2) kind = 'dua-kolom';
  else kind = 'teks';
  return { id: sec.id, name: sec.name || sec.id, kind, share: Math.round(share * 100) / 100, images, rows, mono, cols, placeholders, height: sb.height, bg: sec.fill };
}

const KIND_ID = { tabel: 'tabel', kode: 'blok kode', 'visual-besar': 'visual besar', 'split-visual': 'split teks + visual', 'grid-3': 'grid 3', 'grid-4': 'grid 4+', 'dua-kolom': 'dua kolom teks', teks: 'teks saja' };

/**
 * @returns checks [{id, group, label, severity, pass, nodes, detail, fix}]
 * @param credits Openverse photos used in the doc [{file, creator, title}]
 */
export function visualChecks({ doc, top, bounds = {}, probe = null, spec = null, credits = [], allCopy = '' }) {
  const checks = [];
  const add = (c) => checks.push({ group: GROUP, severity: 'warn', nodes: [], detail: '', ...c, pass: c.pass ?? !c.nodes?.length });
  const landing = !spec || spec.surface === 'landing';
  const secs = pageSections(top, bounds);
  if (secs.length < 2) return checks;
  const shapes = secs.map((s) => sectionShape(s, bounds, doc));
  // first and last strips (navigation, footer) are not part of the rhythm
  const body = shapes.filter((s, i) => !(i === 0 && s.height < 140) && !(i === shapes.length - 1 && shapes.length > 3 && s.kind === 'teks' && s.height < 420));
  const seq = body.map((s) => KIND_ID[s.kind] || s.kind);

  // placeholders inside mockups / instead of photos
  const ph = shapes.flatMap((s) => s.placeholders);
  add({ id: 'placeholders', label: 'Tanpa placeholder (mockup berisi desain nyata, bukan kotak ikon gambar)', severity: 'error', nodes: ph.slice(0, 30), detail: ph.length ? `${ph.length} placeholder gambar/foto` : 'Tidak ada', fix: 'Isi mockup dengan desain nyata: Showcase({frame|project|ref}) di dalam BrowserFrame/PhoneFrame, atau PickPhotos("…") untuk foto; jangan kotak abu dengan ikon gambar.' });

  if (!landing || body.length < 3) return checks;

  // rhythm: consecutive sections of the same shape, one dominant shape
  const runs = [];
  for (let i = 1; i < body.length; i++) if (body[i].kind === body[i - 1].kind) runs.push(body[i].id, body[i - 1].id);
  const counts = {};
  for (const s of body) counts[s.kind] = (counts[s.kind] || 0) + 1;
  const [domKind, domN] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  const dominant = body.length >= 4 && domN / body.length > 0.5;
  add({
    id: 'section-variety',
    label: 'Bentuk section bergantian (tidak mengulang pola yang sama)',
    severity: runs.length >= 4 || dominant ? 'error' : 'warn',
    pass: !runs.length && !dominant,
    nodes: [...new Set(runs)],
    detail: `Urutan: ${seq.join(' → ')}${dominant ? `; ${domN} dari ${body.length} section berbentuk "${KIND_ID[domKind] || domKind}"` : ''}`,
    fix: 'Beri tiap section bentuk sesuai isinya: visual selebar penuh, split teks + visual, bento/grid, galeri contoh, bukti berdampingan, harga, FAQ; jangan judul kiri + teks/tabel berulang.',
  });

  // visual peaks: sections where a picture carries the section
  const peaks = body.filter((s) => s.share >= 0.35);
  const hero = body[0];
  add({ id: 'visual-peaks', label: 'Ada puncak visual (≥ 2 section dipikul gambar/produk)', pass: peaks.length >= 2, nodes: peaks.length >= 2 ? [] : body.filter((s) => s.share < 0.2).map((s) => s.id).slice(0, 6), detail: `${peaks.length} puncak visual dari ${body.length} section${peaks.length ? ': ' + peaks.map((s) => s.name).join(', ') : ''}`, fix: 'Jadikan 2–3 section dipikul visual besar: produk dipakai, contoh hasil di dalam mockup, foto subjek.' });
  add({ id: 'hero-visual', label: 'Layar pertama memperlihatkan produk/subjek secara besar', severity: hero.share < 0.15 ? 'error' : 'warn', pass: hero.share >= 0.3, nodes: hero.share >= 0.3 ? [] : [hero.id], detail: `Visual mengisi ${Math.round(hero.share * 100)}% section pertama`, fix: 'Bangun layar pertama di sekitar produk yang sedang dipakai (desain nyata di jendela app/ponsel), judul pendek di dekatnya.' });

  // show, don't explain
  const explain = body.filter((s) => s.kind === 'tabel' || s.kind === 'kode');
  const show = body.filter((s) => s.share >= 0.25);
  add({ id: 'show-dont-explain', label: 'Tunjukkan, bukan jelaskan (visual lebih banyak dari tabel/kode)', pass: explain.length < Math.max(1, show.length), nodes: explain.map((s) => s.id), detail: `${explain.length} section tabel/kode, ${show.length} section bervisual`, fix: 'Ganti tabel/kode panjang dengan contoh yang terlihat (hasil sebelum/sesudah, mockup beranotasi); sisakan satu tabel bila itu kekuatan utama.' });

  // real imagery
  const imgs = shapes.reduce((n, s) => n + s.images, 0);
  const wantImgs = spec?.signature?.imagery && spec.signature.imagery !== 'none' ? 3 : 2;
  add({ id: 'imagery', label: `Gambar nyata (foto/screenshot/desain) ≥ ${wantImgs}`, pass: imgs >= wantImgs, detail: `${imgs} gambar besar${spec?.signature?.imagery ? `; referensi memakai ${spec.signature.imagery}` : ''}`, fix: 'PickPhotos("subjek konkret") untuk set foto berlisensi terbuka yang sudah di-grade, Showcase(...) untuk desain nyata di dalam mockup.' });

  // a complete selling page
  const copy = allCopy.toLowerCase();
  const missing = [];
  if (!/(rp\s?\d|\$\s?\d|\/\s?bulan|per bulan|gratis|harga)/.test(copy)) missing.push('harga');
  if (!/(faq|pertanyaan|ditanyakan|tanya jawab)/.test(copy)) missing.push('FAQ');
  const lastBody = body[body.length - 1];
  const btnIn = (s) => (probe?.buttons || []).some((b) => bounds[s.id] && b.y >= bounds[s.id].y - (bounds[top.id]?.y || 0) - 2 && b.y <= bounds[s.id].y - (bounds[top.id]?.y || 0) + bounds[s.id].height);
  if (probe && !btnIn(lastBody) && !btnIn(body[body.length - 2] || lastBody)) missing.push('ajakan penutup');
  add({ id: 'selling-page', label: 'Halaman jualan lengkap (harga, FAQ, ajakan penutup)', pass: !missing.length, detail: missing.length ? `Belum ada: ${missing.join(', ')}` : 'Lengkap', fix: 'Tambahkan section harga (paket + syarat), FAQ, dan blok ajakan penutup yang menonjol.' });

  // photo credits (Openverse licenses need attribution)
  const uncredited = credits.filter((c) => c.creator && !allCopy.includes(cleanCreator(c.creator)));
  if (credits.length) add({ id: 'photo-credits', label: 'Foto berlisensi CC diberi atribusi', severity: 'error', pass: !uncredited.length, detail: uncredited.length ? `Belum dikredit: ${uncredited.map((c) => cleanCreator(c.creator)).join(', ')}` : `${credits.length} foto dikredit`, fix: `Tambahkan kredit di footer sebagai satu paragraf ringkas (caption, dipisah " · "): hasil Credits("${top.id}").` });

  // monochrome reflex when the references use colour
  if (probe && spec?.allow?.colorful) {
    let colored = 0;
    for (const b of probe.boxes || []) if (b.bg && chroma(b.bg) > 0.06) colored += b.w * b.h;
    const share = colored / Math.max(1, probe.page.w * probe.page.h);
    add({ id: 'monochrome', label: 'Warna dipakai seperti referensi (bukan monokrom)', pass: share >= 0.03 || imgs >= 3, detail: `Bidang berwarna ${Math.round(share * 1000) / 10}% halaman; referensi memakai warna ekspresif`, fix: 'Beri tiap peran warna ($color.role-*) satu tugas yang terlihat: bidang warna, latar section, ilustrasi, aksen per kategori.' });
  }
  return checks;
}
