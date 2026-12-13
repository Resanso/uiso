// Scripted "model" used when no ANTHROPIC_API_KEY is set. It drives the exact same executor/events as the
// real agent, so the whole pipeline (sandbox, rollback, layout check, screenshots, live canvas) is exercised.
import { execute } from './executor.js';
import { resultEvent } from './agent.js';
import { presetById, presetVariables } from '../shared/presets.js';

const J = JSON.stringify;

function contentFor(session) {
  const ref = session.reference?.info;
  const pick = (arr, i, d) => (arr && arr[i] ? arr[i] : d);
  if (ref) {
    const hs = (ref.headings || []).map((h) => h.replace(/^H\d: /, ''));
    return {
      brand: (ref.title || 'Brand').split(/[|\-–—:]/)[0].trim().slice(0, 24),
      nav: (ref.nav || []).filter((n) => n.length < 18).slice(0, 4),
      h1: pick(hs, 0, ref.title || 'Judul utama'),
      lead: ref.description || pick(hs, 1, 'Deskripsi singkat produk.'),
      features: [pick(hs, 1, 'Fitur satu'), pick(hs, 2, 'Fitur dua'), pick(hs, 3, 'Fitur tiga')],
      cta: pick(ref.buttons, 0, 'Mulai sekarang').slice(0, 22),
    };
  }
  return {
    brand: 'Sangrai',
    nav: ['Biji kopi', 'Langganan', 'Cerita kami', 'Kontak'],
    h1: 'Kopi segar dari petani Gayo, sampai di rumahmu tiap minggu',
    lead: 'Kami menyangrai dalam batch kecil setiap Senin dan mengirimnya dalam 48 jam. Pilih profil rasa, atur jadwal, berhenti kapan saja.',
    features: ['Disangrai sesuai pesanan', 'Langsung dari petani', 'Atur jadwal sesukamu'],
    cta: 'Mulai langganan',
  };
}

function steps(session, presetId) {
  const preset = presetById(presetId) || presetById('editorial-hangat');
  const c = contentFor(session);
  const theme = preset.defaultTheme || 'light';
  const featDesc = [
    'Setiap kantong disangrai maksimal tiga hari sebelum dikirim, jadi aromanya masih utuh saat dibuka.',
    'Kami membeli langsung dari koperasi di Takengon dengan harga di atas pasar, tanpa perantara.',
    'Kirim mingguan atau dua mingguan. Lewati, jeda, atau ganti biji dari satu halaman.',
  ];
  const featIcons = ['flame', 'sprout', 'calendar-clock'];
  return [
    {
      text: `Saya mulai dengan token gaya "${preset.name}" (warna OKLCH light/dark, font ${preset.fonts.heading} + ${preset.fonts.body}), lalu membuat layar desktop 1440px di ruang kosong kanvas.`,
      title: 'Token & layar',
      code: `SetVariables(${J(presetVariables(preset))});
const pos = FindEmptySpace(1440, 3000);
const screen = Insert(DOC, { type:"frame", name:"Desain — ${c.brand}", x: pos.x, y: pos.y, width:1440, height:"fit_content",
  layout:"vertical", fill:"$color.bg", theme:${J(theme)} });
return screen;`,
    },
    {
      text: 'Navigasi: wordmark teks (bukan logo gambar), tautan, dan satu tombol utama yang saya jadikan komponen agar bisa dipakai ulang.',
      title: 'Navigasi',
      code: `const screen = (await Get((n, ctx) => ctx.depth === 0 && n.name === ${J('Desain — ' + c.brand)} ? n.id : undefined)).pop();
const nav = Insert(screen, { type:"frame", name:"Nav", layout:"horizontal", width:"fill_container", padding:[24,80],
  justifyContent:"space_between", alignItems:"center", stroke:{ color:"$color.border", thickness:{ bottom:1 } } });
Insert(nav, { type:"text", name:"Wordmark", content:${J(c.brand)}, fontFamily:"$font.heading", fontSize:24, fontWeight:600, letterSpacing:-0.5, fill:"$color.text" });
const links = Insert(nav, { type:"frame", name:"Tautan", layout:"horizontal", gap:36, alignItems:"center" });
for (const l of ${J(c.nav)}) Insert(links, { type:"text", content:l, fontFamily:"$font.body", fontSize:15, fontWeight:500, fill:"$color.muted" });
Insert(nav, { type:"frame", name:"Tombol utama", reusable:true, layout:"horizontal", gap:8, alignItems:"center", padding:[12,20],
  cornerRadius:"$radius.md", fill:"$color.accent", children:[
    { id:"label", type:"text", content:${J(c.cta)}, fontFamily:"$font.body", fontSize:15, fontWeight:600, fill:"$color.accent-text" },
    { id:"ikon", type:"icon", name:"arrow-right", size:16, color:"$color.accent-text" } ] });
return Outline(nav, 2);`,
    },
    {
      text: 'Hero dua kolom: judul besar di kiri dengan satu CTA utama, foto di kanan. (Paragrafnya sengaja saya biarkan auto-width dulu — pemeriksaan otomatis akan menangkapnya.)',
      title: 'Hero',
      code: `const screen = (await Get((n, ctx) => ctx.depth === 0 && n.name === ${J('Desain — ' + c.brand)} ? n.id : undefined)).pop();
const btn = (await Get(screen, (n) => n.name === "Tombol utama" ? n.id : undefined))[0];
const hero = Insert(screen, { type:"frame", name:"Hero", layout:"horizontal", width:"fill_container", padding:[96,80,112,80], gap:64, alignItems:"center" });
const left = Insert(hero, { type:"frame", name:"Hero teks", layout:"vertical", width:"fill_container", gap:24 });
Insert(left, { type:"text", name:"Eyebrow", content:"Roastery kecil · Bandung", fontFamily:"$font.body", fontSize:13, fontWeight:600, letterSpacing:1, textCase:"upper", fill:"$color.accent" });
Insert(left, { type:"text", name:"Judul", content:${J(c.h1)}, fontFamily:"$font.heading", fontSize:64, fontWeight:600, lineHeight:1.05, letterSpacing:-1.5, fill:"$color.text", width:"fill_container" });
Insert(left, { type:"text", name:"Lead", content:${J(c.lead)}, fontFamily:"$font.body", fontSize:19, lineHeight:1.6, fill:"$color.muted" });
const actions = Insert(left, { type:"frame", name:"Aksi", layout:"horizontal", gap:20, alignItems:"center", padding:[8,0,0,0] });
Insert(actions, { type:"ref", ref:btn });
Insert(actions, { type:"text", content:"Lihat pilihan biji", fontFamily:"$font.body", fontSize:15, fontWeight:600, fill:"$color.text", textDecoration:"underline" });
// honest placeholder for a product photo (no image API): soft surface + muted icon + caption
Insert(hero, { type:"frame", name:"Foto hero (placeholder)", width:560, height:600, cornerRadius:"$radius.lg", fill:"$color.surface",
  layout:"vertical", justifyContent:"center", alignItems:"center", gap:12, stroke:{ color:"$color.border", thickness:1 }, children:[
    { type:"icon", name:"coffee", size:40, color:"$color.muted", strokeWidth:1.5 },
    { type:"text", content:"Foto produk: kantong kopi & biji sangrai", fontFamily:"$font.body", fontSize:14, fill:"$color.muted" } ] });
return hero;`,
    },
    {
      text: 'Pemeriksaan otomatis melaporkan paragraf lead meluap (teks satu baris). Saya perbaiki di tempat — lebar mengikuti kolom, dibatasi ~600px agar panjang baris nyaman — lalu cek ulang dan ambil screenshot hero.',
      title: 'Verifikasi & perbaiki hero',
      code: `const hero = (await Get((n) => n.name === "Hero" ? n.id : undefined))[0];
const lead = (await Get(hero, (n) => n.name === "Lead" ? n.id : undefined))[0];
Update(lead, { width:"fill_container", maxWidth:600, textGrowth:"fixed-width" });
const judul = (await Get(hero, (n) => n.name === "Judul" ? n.id : undefined))[0];
Update(judul, { maxWidth:640 });
Print("Masalah tersisa di hero:", await Check(hero));
await TakeScreenshot([hero]);`,
    },
    {
      text: 'Tiga keunggulan sebagai kolom sederhana tanpa kartu — satu komponen "Fitur" (ikon, judul, deskripsi) dan dua instance dengan override.',
      title: 'Bagian keunggulan',
      code: `const screen = (await Get((n, ctx) => ctx.depth === 0 && n.name === ${J('Desain — ' + c.brand)} ? n.id : undefined)).pop();
const sec = Insert(screen, { type:"frame", name:"Keunggulan", layout:"vertical", width:"fill_container", padding:[96,80], gap:56, fill:"$color.surface" });
const head = Insert(sec, { type:"frame", name:"Kepala", layout:"vertical", gap:12, width:"fill_container" });
Insert(head, { type:"text", content:"Kenapa langganan di ${c.brand}", fontFamily:"$font.heading", fontSize:40, fontWeight:600, letterSpacing:-1, lineHeight:1.15, fill:"$color.text", width:640 });
const row = Insert(sec, { type:"frame", name:"Kolom", layout:"horizontal", gap:48, width:"fill_container" });
const feat = Insert(row, { type:"frame", name:"Fitur", reusable:true, layout:"vertical", gap:16, width:"fill_container", padding:[24,0,0,0],
  stroke:{ color:"$color.border", thickness:{ top:1 } }, children:[
    { id:"ikon", type:"icon", name:${J(featIcons[0])}, size:24, color:"$color.accent", strokeWidth:1.75 },
    { id:"judul", type:"text", content:${J(c.features[0])}, fontFamily:"$font.heading", fontSize:22, fontWeight:600, lineHeight:1.25, fill:"$color.text", width:"fill_container" },
    { id:"isi", type:"text", content:${J(featDesc[0])}, fontFamily:"$font.body", fontSize:16, lineHeight:1.6, fill:"$color.muted", width:"fill_container" } ] });
for (let i = 1; i < 3; i++) {
  Insert(row, { type:"ref", ref:feat, width:"fill_container", overrides:{
    ikon:{ name:${J(featIcons)}[i] }, judul:{ content:${J(c.features)}[i] }, isi:{ content:${J(featDesc)}[i] } } });
}
return Check(sec);`,
    },
    {
      text: 'Angka kunci dalam satu baris dengan pemisah garis, lalu blok CTA penutup dan footer.',
      title: 'Angka, CTA & footer',
      code: `const screen = (await Get((n, ctx) => ctx.depth === 0 && n.name === ${J('Desain — ' + c.brand)} ? n.id : undefined)).pop();
const btn = (await Get(screen, (n) => n.name === "Tombol utama" && !n.__instanceOf ? n.id : undefined))[0];
const stats = Insert(screen, { type:"frame", name:"Angka", layout:"horizontal", width:"fill_container", padding:[72,80], gap:0 });
const data = [["48 jam","dari sangrai ke pintu"],["12","koperasi petani mitra"],["4.9/5","rating dari 2.300 pelanggan"]];
data.forEach(([a,b], i) => {
  Insert(stats, { type:"frame", layout:"vertical", gap:6, width:"fill_container", padding:[0,32],
    stroke: i ? { color:"$color.border", thickness:{ left:1 } } : undefined, children:[
      { type:"text", content:a, fontFamily:"$font.heading", fontSize:48, fontWeight:600, letterSpacing:-1, fill:"$color.text" },
      { type:"text", content:b, fontFamily:"$font.body", fontSize:16, fill:"$color.muted" } ] });
});
const cta = Insert(screen, { type:"frame", name:"CTA", layout:"vertical", width:"fill_container", padding:[96,80], gap:24, alignItems:"center", fill:"$color.text" });
Insert(cta, { type:"text", content:"Kantong pertama gratis ongkir", fontFamily:"$font.heading", fontSize:48, fontWeight:600, letterSpacing:-1, fill:"$color.bg", textAlign:"center" });
Insert(cta, { type:"text", content:"Atur profil rasa dalam dua menit. Tanpa kontrak, berhenti kapan saja.", fontFamily:"$font.body", fontSize:18, lineHeight:1.6, fill:"$color.border", textAlign:"center", width:560 });
Insert(cta, { type:"ref", ref:btn, overrides:{ label:{ content:"Pilih profil rasa" } } });
const foot = Insert(screen, { type:"frame", name:"Footer", layout:"horizontal", width:"fill_container", padding:[32,80], justifyContent:"space_between", alignItems:"center" });
Insert(foot, { type:"text", content:"© 2026 ${/roastery/i.test(c.brand) ? c.brand : c.brand + " Roastery"}", fontFamily:"$font.body", fontSize:14, fill:"$color.muted" });
const soc = Insert(foot, { type:"frame", layout:"horizontal", gap:20 });
for (const ic of ["globe","mail","map-pin"]) Insert(soc, { type:"icon", name:ic, size:20, color:"$color.muted" });
return "ok";`,
    },
    {
      text: 'Pemeriksaan akhir seluruh layar dan screenshot bagian atas.',
      title: 'Pemeriksaan akhir',
      code: `const screen = (await Get((n, ctx) => ctx.depth === 0 && n.name === ${J('Desain — ' + c.brand)} ? n.id : undefined)).pop();
const problems = await Check(screen);
Print("Masalah:", problems.length ? problems : "tidak ada");
const parts = await Get(screen, (n, ctx) => ctx.depth === 1 ? n.id : undefined);
await TakeScreenshot([parts[0], parts[1]]);
return (await Get(screen)).bounds;`,
    },
  ];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runMock(session, userText, { emit, preset }) {
  // test hook: "/skrip [{title, code}, ...]" runs exactly these snippets (used by the e2e sync tests)
  if (process.env.MINI_PEN_TEST_HOOKS === '1' && /^\/skrip\s/.test(userText || '')) {
    const list = JSON.parse(userText.replace(/^\/skrip\s+/, ''));
    return runSteps(session, emit, list.map((s, i) => ({ text: s.text || `Langkah ${i + 1}`, title: s.title || `Langkah ${i + 1}`, code: s.code, pause: s.pause ?? 0 })));
  }
  const lower = (userText || '').toLowerCase();
  // simple iteration support so the chat loop can be tried without a key
  if (session.mockBuilt && /aksen|warna/.test(lower)) {
    return runSteps(session, emit, [
      {
        text: '(mode mock) Mengganti warna aksen secara global lewat variabel — semua tombol, ikon, dan label ikut berubah.',
        title: 'Ganti aksen',
        code: `SetVariables({ "color.accent": { type:"color", value:{ light:"oklch(0.5 0.13 160)", dark:"oklch(0.75 0.12 160)" } },
  "color.accent-soft": { type:"color", value:{ light:"oklch(0.94 0.04 160)", dark:"oklch(0.3 0.05 160)" } } });
return GetVariables()["color.accent"];`,
      },
    ]);
  }
  if (session.mockBuilt && /padat|rapat|compact/.test(lower)) {
    return runSteps(session, emit, [
      {
        text: '(mode mock) Mengurangi padding vertikal section dan gap agar lebih padat, tanpa membangun ulang.',
        title: 'Lebih padat',
        code: `const n = await Get((node, ctx) => ctx.depth === 1 && Array.isArray(node.padding) ? { id: node.id, padding: node.padding } : undefined);
for (const { id, padding } of n) Update(id, { padding: padding.map((v, i) => (i % 2 === 0 ? Math.round(v * 0.65) : v)) });
return n.length + " section dipadatkan";`,
      },
    ]);
  }
  await runSteps(session, emit, steps(session, preset));
  session.mockBuilt = true;
  emit({ type: 'text_delta', text: '\n\n**Ringkasan (mode mock, tanpa API):**\n- Token warna OKLCH + font dari preset, dipakai lewat variabel\n- Komponen "Tombol utama" dan "Fitur" dipakai ulang lewat instance\n- Masalah luapan teks di hero terdeteksi otomatis lalu diperbaiki di tempat\n- Pemeriksaan akhir dan screenshot dilakukan oleh Chromium headless\n' });
}

async function runSteps(session, emit, list) {
  let i = 0;
  for (const s of list) {
    if (session.abort?.signal.aborted) throw new Error('Dibatalkan');
    emit({ type: 'text_delta', text: (i++ ? '\n\n' : '') + s.text });
    await sleep(s.pause ?? 250);
    const toolId = `mock_${Date.now()}_${i}`;
    emit({ type: 'tool_start', toolId, title: s.title });
    emit({ type: 'tool_run', toolId, title: s.title, code: s.code });
    const res = await execute(session, s.code, { title: s.title });
    emit(resultEvent(toolId, res));
    if (res.ok) emit({ type: 'doc', doc: session.doc });
    else emit({ type: 'status', text: `Error di langkah "${s.title}": ${res.error}` });
  }
}
