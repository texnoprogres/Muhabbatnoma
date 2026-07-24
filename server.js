require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json({ limit: '12mb' }));

const PORT = process.env.PORT || 3000;

// Parollar va maxfiy kalit to'g'ridan-to'g'ri shu yerda o'rnatilgan —
// Railway'da qo'shimcha Variables kiritish shart emas.
// Xohlasangiz, pastdagi qiymatlarni o'zgartirib qayta deploy qilishingiz mumkin.
const JWT_SECRET = process.env.JWT_SECRET || 'mashhura-islombek-maxfiy-2026-qalb-kaliti';
const ISLOMBEK_PASSWORD = process.env.ISLOMBEK_PASSWORD || '12042000';
const MASHHURA_PASSWORD = process.env.MASHHURA_PASSWORD || '09052005';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
    ? { rejectUnauthorized: false }
    : false
});

/* =========================================================
   BAZANI TAYYORLASH
========================================================= */
async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS letters (
      id SERIAL PRIMARY KEY,
      sender TEXT NOT NULL,
      receiver TEXT NOT NULL,
      text TEXT NOT NULL,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_messages (
      id SERIAL PRIMARY KEY,
      sender TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS memories (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      memory_date DATE,
      uploaded_by TEXT,
      file_name TEXT,
      file_type TEXT,
      file_data BYTEA,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS voice_messages (
      id SERIAL PRIMARY KEY,
      sender TEXT NOT NULL,
      audio_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS surprise_state (
      id INT PRIMARY KEY DEFAULT 1,
      shown_indices INT[] DEFAULT '{}',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  await pool.query(`
    INSERT INTO surprise_state (id, shown_indices)
    VALUES (1, '{}')
    ON CONFLICT (id) DO NOTHING;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  await seedUsers();
}

async function seedUsers() {
  const users = [
    { username: 'islombek', display: 'Islombek', pass: ISLOMBEK_PASSWORD },
    { username: 'mashhura', display: 'Mashhura', pass: MASHHURA_PASSWORD }
  ];

  for (const u of users) {
    if (!u.pass) {
      console.warn(`OGOHLANTIRISH: ${u.username} uchun parol topilmadi.`);
      continue;
    }
    const hash = await bcrypt.hash(u.pass, 10);
    const existing = await pool.query('SELECT id FROM users WHERE username=$1', [u.username]);
    if (existing.rows.length === 0) {
      await pool.query(
        'INSERT INTO users (username, display_name, password_hash) VALUES ($1,$2,$3)',
        [u.username, u.display, hash]
      );
    } else {
      await pool.query('UPDATE users SET password_hash=$1 WHERE username=$2', [hash, u.username]);
    }
  }
}

/* =========================================================
   AUTH MIDDLEWARE
========================================================= */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Token topilmadi' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Token yaroqsiz yoki muddati o\'tgan' });
  }
}

function otherUser(username) {
  return username === 'islombek' ? 'mashhura' : 'islombek';
}

/* =========================================================
   AUTH ROUTE'LARI
========================================================= */
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Foydalanuvchi nomi va parol kerak' });
  }
  const result = await pool.query('SELECT * FROM users WHERE username=$1', [String(username).toLowerCase()]);
  const user = result.rows[0];
  if (!user) return res.status(401).json({ error: 'Foydalanuvchi topilmadi' });

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'Parol noto\'g\'ri' });

  const token = jwt.sign(
    { username: user.username, displayName: user.display_name },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
  res.json({ token, displayName: user.display_name, username: user.username });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ username: req.user.username, displayName: req.user.displayName });
});

/* =========================================================
   XATLAR (LETTERS)
========================================================= */
app.get('/api/letters', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT * FROM letters ORDER BY created_at DESC');
  res.json(result.rows);
});

app.post('/api/letters', requireAuth, async (req, res) => {
  const { text } = req.body;
  if (!text || !text.trim()) return res.status(400).json({ error: 'Matn bo\'sh' });
  const sender = req.user.username;
  const receiver = otherUser(sender);
  const result = await pool.query(
    `INSERT INTO letters (sender, receiver, text) VALUES ($1,$2,$3) RETURNING *`,
    [sender, receiver, text.trim()]
  );
  res.json(result.rows[0]);
});

app.post('/api/letters/:id/read', requireAuth, async (req, res) => {
  await pool.query('UPDATE letters SET is_read=TRUE WHERE id=$1 AND receiver=$2', [req.params.id, req.user.username]);
  res.json({ ok: true });
});

/* =========================================================
   CHAT
========================================================= */
app.get('/api/chat', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT * FROM chat_messages ORDER BY created_at ASC LIMIT 300');
  res.json(result.rows);
});

app.post('/api/chat', requireAuth, async (req, res) => {
  const { text } = req.body;
  if (!text || !text.trim()) return res.status(400).json({ error: 'Matn bo\'sh' });
  const result = await pool.query(
    `INSERT INTO chat_messages (sender, text) VALUES ($1,$2) RETURNING *`,
    [req.user.username, text.trim()]
  );
  res.json(result.rows[0]);
});

/* =========================================================
   XOTIRALAR (MEMORIES) — rasm / PDF / jadval fayllari
========================================================= */
app.get('/api/memories', requireAuth, async (req, res) => {
  const result = await pool.query(
    `SELECT id, title, description, memory_date, uploaded_by, file_name, file_type, created_at
     FROM memories ORDER BY memory_date ASC NULLS LAST, created_at ASC`
  );
  res.json(result.rows);
});

// file: { name, type, dataBase64 } ixtiyoriy
app.post('/api/memories', requireAuth, async (req, res) => {
  const { title, description, date, file } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'Sarlavha kerak' });

  let fileName = null, fileType = null, fileBuffer = null;
  if (file && file.dataBase64) {
    fileName = file.name || 'fayl';
    fileType = file.type || 'application/octet-stream';
    const base64 = file.dataBase64.includes(',') ? file.dataBase64.split(',')[1] : file.dataBase64;
    fileBuffer = Buffer.from(base64, 'base64');
    if (fileBuffer.length > 8 * 1024 * 1024) {
      return res.status(400).json({ error: 'Fayl juda katta (8MB dan oshmasin)' });
    }
  }

  const result = await pool.query(
    `INSERT INTO memories (title, description, memory_date, uploaded_by, file_name, file_type, file_data)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING id, title, description, memory_date, uploaded_by, file_name, file_type, created_at`,
    [title.trim(), description || '', date || null, req.user.username, fileName, fileType, fileBuffer]
  );
  res.json(result.rows[0]);
});

app.get('/api/memories/:id/file', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT file_name, file_type, file_data FROM memories WHERE id=$1', [req.params.id]);
  const row = result.rows[0];
  if (!row || !row.file_data) return res.status(404).send('Fayl topilmadi');
  res.setHeader('Content-Type', row.file_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(row.file_name || 'fayl')}"`);
  res.send(row.file_data);
});

/* =========================================================
   OVOZLI XABARLAR
========================================================= */
app.get('/api/voice', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT id, sender, created_at FROM voice_messages ORDER BY created_at DESC');
  res.json(result.rows);
});

app.post('/api/voice', requireAuth, async (req, res) => {
  const { dataBase64 } = req.body;
  if (!dataBase64) return res.status(400).json({ error: 'Audio topilmadi' });
  const base64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length > 8 * 1024 * 1024) {
    return res.status(400).json({ error: 'Audio juda katta' });
  }
  const result = await pool.query(
    `INSERT INTO voice_messages (sender, audio_data) VALUES ($1,$2) RETURNING id, sender, created_at`,
    [req.user.username, buffer]
  );
  res.json(result.rows[0]);
});

app.get('/api/voice/:id/file', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT audio_data FROM voice_messages WHERE id=$1', [req.params.id]);
  const row = result.rows[0];
  if (!row) return res.status(404).send('Topilmadi');
  res.setHeader('Content-Type', 'audio/webm');
  res.send(row.audio_data);
});

/* =========================================================
   KUNLIK SYURPRIZ — 77 ta, takrorlanmasdan aylanadi
========================================================= */
const SURPRISES = [
  "Bugun ham eng birinchi o'ylagan odamim — sensan.",
  "Sen kulganingda dunyo bir zum to'xtaydi.",
  "Har qanday uzoqlik ham bizni ajrata olmaydi.",
  "Seni sevishni har kuni qaytadan o'rganaman va har safar ko'proq sevib qolaman.",
  "Sensiz kun — rangsiz kun.",
  "Eng katta baxtim — seni topganim.",
  "Qo'lingni ushlab, dunyoni birga ko'rishni xohlayman.",
  "Sen mening eng yaxshi qarorim va eng katta baxtimsan.",
  "Har bir 'xayrli tong' senga aytilishi kerak, boshqa hech kimga emas.",
  "Yonimda bo'lmasang ham, yuragimda doim sensan.",
  "Seni sevaman — bu uch so'zga butun dunyoni sig'dirdim.",
  "Bugun ham senga minnatdorman, chunki sen borsan.",
  "Sen bilan sodda kun ham bayramga aylanadi.",
  "Eng chiroyli xayolim — biz haqimizdagi kelajak.",
  "Seni o'ylab kulib yuboraman, hech kim buni bilmaydi, endi sen bilasan.",
  "Sen mening tinchligimsan.",
  "Har kuni senga bo'lgan sevgim biroz ko'proq bo'lib boryapti.",
  "Sen bilan hech narsa qilmaslik ham eng yaxshi mashg'ulot.",
  "Yuragimning eng iliq burchagi — faqat senga tegishli.",
  "Sen borsang, qolgan hammasi bir ahamiyatsiz tafsilot.",
  "Seni sog'inish — mening kunlik ishimga aylandi.",
  "Har bir yaxshi xabarni birinchi bo'lib senga aytgim keladi.",
  "Sensiz ham yashash mumkin, lekin sen bilan yashash — bu ma'no.",
  "Kulishing eng sevimli musiqam.",
  "Har kuni senga qayta oshiq bo'laman.",
  "Sen — men yozgan eng chiroyli hikoyaning bosh qahramonisan.",
  "Ko'zlaringda men uchun butun bir olam bor.",
  "Senga qarab turib, kelajakni ko'raman.",
  "Har bir qiyinchilik ham sen borsang osonlashadi.",
  "Sen bilan sukut ham ma'noli.",
  "Seni sevish — men uchun eng tabiiy narsa.",
  "Bugun sen haqingda o'ylab, ich-ichimdan yiliy tortdim.",
  "Har safar telefonim jiringlaganida, sen bo'lishingni umid qilaman.",
  "Sen mening kunimni yaxshilash uchun hech narsa qilmasang ham, borliging yetarli.",
  "Seni sevganim uchun har kuni Xudoga shukr qilaman.",
  "Eng katta orzuim — seni doim baxtli ko'rish.",
  "Sen mening yuragimdagi eng yorug' nur.",
  "Har qanday tundan keyin, sen bilan tong yaxshiroq keladi.",
  "Seni o'ylash — mening eng yoqimli odatim.",
  "Sen mening 'uyim' degan tuyg'uning o'zisan.",
  "Har lahza senga bo'lgan hurmatim ortib boryapti.",
  "Sen bo'lmasang, mening kulgim yarim bo'lardi.",
  "Sening ovozing — mening eng sevimli musiqam.",
  "Seni sevaman, deb necha marta aytsam ham, yana aytgim keladi.",
  "Sen mening eng katta motivatsiyamsan.",
  "Har qanday yomon kun ham sen bilan gaplashgach yaxshilanadi.",
  "Seni o'ylashdan charchamayman.",
  "Sen mening kelajagimning eng chiroyli qismisan.",
  "Har kuni sen uchun yaxshiroq inson bo'lishga harakat qilaman.",
  "Sen bilan bo'lgan har bir xotira — mening xazinam.",
  "Seni sog'inganimda, faqat senga yozaman, boshqa hech kimga emas.",
  "Sen mening hayotimga kirganingdan beri hammasi ma'noliroq.",
  "Har kuni senga yangicha sevgi bilan uyg'onaman.",
  "Sen — mening tinch uyqumning sababisan.",
  "Seni sevish mendan hech qanday kuch talab qilmaydi, u tabiiy oqadi.",
  "Har qanday masofa ham sevgimizni kamaytira olmaydi.",
  "Sen bilan kelajak haqida o'ylash meni tinchlantiradi.",
  "Sening baxting — mening asosiy maqsadim.",
  "Har kuni senga yaxshiroq bo'lishga va'da beraman.",
  "Sen mening eng sodiq tarafdorimsan, men ham seniki bo'laman.",
  "Seni ko'rmasam ham, borliging meni kuchli qiladi.",
  "Sen mening qalbimdagi eng issiq joysan.",
  "Har safar sen haqingda gapirganimda, ovozim yumshab qoladi.",
  "Sen mening eng katta baxtim, eng aziz insonim.",
  "Seni sevish — mening eng yaxshi qarorlarimdan biri.",
  "Sen bilan hazil ham, jiddiy suhbat ham bir xil yoqadi.",
  "Har kuni seni ko'proq qadrlashni o'rganaman.",
  "Sen mening yuragimning bosh mehmonisan.",
  "Seni o'ylab yozgan har bir satr — sevgi bilan to'la.",
  "Sen mening eng go'zal kutilmagan sovg'am edi.",
  "Har qanday tashvish ham sen bilan gaplashgach yengillashadi.",
  "Sen mening ertangi kunimga umid bag'ishlaysan.",
  "Seni sevaman — bu haqiqat, har kuni tasdiqlanadigan haqiqat.",
  "Sen mening baxtimning manbasisan.",
  "Har lahza senga yaqinroq bo'lishni xohlayman.",
  "Sen mening hayotimning eng yaxshi bobisan.",
  "Seni sevishni hech qachon to'xtatmayman.",
  "Sen borsang, har kun bayram."
];

app.get('/api/surprises/next', requireAuth, async (req, res) => {
  const stateRes = await pool.query('SELECT shown_indices FROM surprise_state WHERE id=1');
  let shown = stateRes.rows[0]?.shown_indices || [];

  if (shown.length >= SURPRISES.length) {
    shown = [];
  }

  const remaining = SURPRISES.map((_, i) => i).filter(i => !shown.includes(i));
  const pick = remaining[Math.floor(Math.random() * remaining.length)];
  const newShown = [...shown, pick];

  await pool.query('UPDATE surprise_state SET shown_indices=$1, updated_at=NOW() WHERE id=1', [newShown]);

  res.json({ text: SURPRISES[pick], remaining: SURPRISES.length - newShown.length });
});

/* =========================================================
   O'YIN — 10 ta savol, ballar, romantik status
========================================================= */
const GAME_QUESTIONS = [
  { q: "Bugun kayfiyating qanday?", opts: [
    { text: "Ajoyib, sen tufayli", pts: 10 },
    { text: "Yaxshi, lekin seni sog'indim", pts: 8 },
    { text: "Zerikkanman, senga yozyapman", pts: 6 }
  ]},
  { q: "Eng yoqadigan payting qaysi?", opts: [
    { text: "Birga kulganimiz", pts: 10 },
    { text: "Uzoqdan gaplashganimiz", pts: 8 },
    { text: "Jim o'tirib ham yaxshi bo'lgan paytlar", pts: 9 }
  ]},
  { q: "Kelasi safar birga nima qilsak?", opts: [
    { text: "Sayr qilsak", pts: 9 },
    { text: "Film ko'rsak", pts: 8 },
    { text: "Shunchaki gaplashsak", pts: 7 }
  ]},
  { q: "Meni eslasang nima his qilasan?", opts: [
    { text: "Iliqlik", pts: 9 },
    { text: "Sog'inch", pts: 10 },
    { text: "Kulgi", pts: 8 }
  ]},
  { q: "Bizning kelajagimiz haqida nima o'ylaysan?", opts: [
    { text: "Chiroyli bo'ladi", pts: 9 },
    { text: "Birga bo'lamiz, aminman", pts: 10 },
    { text: "Sabr bilan kutaman", pts: 7 }
  ]},
  { q: "Kun davomida meni necha marta eslaysan?", opts: [
    { text: "Har soatda", pts: 10 },
    { text: "Bir necha marta", pts: 7 },
    { text: "Doim, deyarli to'xtamayman", pts: 10 }
  ]},
  { q: "Eng sevimli xotiramiz nima haqida?", opts: [
    { text: "Birinchi uchrashuvimiz", pts: 9 },
    { text: "Birga kulgan kunimiz", pts: 9 },
    { text: "Hali eng go'zali oldinda", pts: 10 }
  ]},
  { q: "Uzoqda bo'lganimizda o'zingni qanday his qilasan?", opts: [
    { text: "Sog'inaman, lekin ishonaman", pts: 9 },
    { text: "Biroz qiynalaman", pts: 6 },
    { text: "Har lahza yoningdaday his qilaman", pts: 10 }
  ]},
  { q: "Sen uchun sevgi nima?", opts: [
    { text: "Sabr va tushunish", pts: 9 },
    { text: "Har kuni tanlash", pts: 10 },
    { text: "Iliqlik va xotirjamlik", pts: 8 }
  ]},
  { q: "Meni bir so'z bilan ta'riflasang?", opts: [
    { text: "Sevgilim", pts: 10 },
    { text: "Tinchligim", pts: 9 },
    { text: "Baxtim", pts: 10 }
  ]}
];

app.get('/api/game/questions', requireAuth, (req, res) => {
  // pts larni yubormaymiz — client oldindan bilib qolmasin
  const publicQuestions = GAME_QUESTIONS.map(q => ({
    q: q.q,
    opts: q.opts.map(o => o.text)
  }));
  res.json(publicQuestions);
});

app.post('/api/game/submit', requireAuth, (req, res) => {
  const { answers } = req.body; // array of {qIndex, optIndex}
  if (!Array.isArray(answers)) return res.status(400).json({ error: 'Noto\'g\'ri format' });

  let total = 0, max = 0;
  GAME_QUESTIONS.forEach((q, i) => {
    max += Math.max(...q.opts.map(o => o.pts));
    const ans = answers.find(a => a.qIndex === i);
    if (ans && q.opts[ans.optIndex]) total += q.opts[ans.optIndex].pts;
  });

  const percent = Math.round((total / max) * 100);
  const statuses = [
    { min: 95, text: "Bugun seni juda sevaman ❤️" },
    { min: 88, text: "Sen bugungi kunimning eng chiroyli qismisan 🌹" },
    { min: 80, text: "Hozir seni bag'rimga bosgim kelyapti 🤍" },
    { min: 70, text: "Bugun sen menga juda keraksan 🥹" },
    { min: 55, text: "Bugun seni juda sog'indim ❤️" },
    { min: 0, text: "Biroz seni sog'indim 😊" }
  ];
  const status = statuses.find(s => percent >= s.min).text;

  res.json({ percent, status });
});

/* =========================================================
   SOZLAMALAR (masalan: boshlanish sanasi) — ikkalasiga umumiy
========================================================= */
app.get('/api/settings/:key', requireAuth, async (req, res) => {
  const result = await pool.query('SELECT value FROM settings WHERE key=$1', [req.params.key]);
  res.json({ value: result.rows[0]?.value || null });
});

app.post('/api/settings/:key', requireAuth, async (req, res) => {
  const { value } = req.body;
  await pool.query(
    `INSERT INTO settings (key, value) VALUES ($1,$2)
     ON CONFLICT (key) DO UPDATE SET value=$2`,
    [req.params.key, value]
  );
  res.json({ ok: true });
});

/* =========================================================
   STATIK FAYLLAR VA LOGIN QATNOVI
   (faqat shu 2 ta HTML fayl ochiq qilinadi — server.js kabi
   boshqa fayllar internetdan ko'rinmaydi)
========================================================= */
app.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});
app.get('/app.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'app.html'));
});
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'login.html'));
});

initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`Server ${PORT}-portda ishga tushdi`));
  })
  .catch(err => {
    console.error('Bazani ishga tushirishda xatolik:', err);
    process.exit(1);
  });
