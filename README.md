# Mashhura & Islombek — shaxsiy sevgi ilovasi

Ma'lumotlar hech qanday faylда emas — Railway'dagi PostgreSQL bazasida saqlanadi.

## Kirish ma'lumotlari

- Islombek → foydalanuvchi nomi: `islombek`, parol: `12042000`
- Mashhura → foydalanuvchi nomi: `mashhura`, parol: `09052005`

(Parolni keyin o'zgartirmoqchi bo'lsangiz, `server.js` faylining boshida
`ISLOMBEK_PASSWORD` va `MASHHURA_PASSWORD` qatorlarini toping va o'zgartiring,
so'ng GitHub'ga qayta yuklab, Railway'da qayta deploy bo'lishini kuting.)

## 1-qadam — Eski loyihani Railway'da butunlay o'chirish (agar bo'lsa)

Chalkashlikni oldini olish uchun, agar avval Railway'da shu loyihani yaratgan bo'lsangiz:
1. Railway'da eski "Muhabbatnoma" service'ini oching.
2. "Settings" → eng pastga tushing → "Delete Service" orqali o'chiring.
3. Agar Postgres ham qo'shilgan bo'lsa, uni ham o'chiring — toza boshlaymiz.

## 2-qadam — GitHub repo'ni tozalash

1. GitHub'dagi `Muhabbatnoma` repongizni oching.
2. Barcha eski fayllarni o'chiring (har birini oching → chelak belgisi → "Commit").
3. Ushbu papkadagi barcha fayllarni ("Add file → Upload files") qayta yuklang:
   - `package.json`
   - `.gitignore`
   - `server.js`
   - `login.html`
   - `app.html`
   - `README.md`
4. "Commit changes" tugmasini bosing.

## 3-qadam — Railway'da yangidan boshlash

1. [railway.app](https://railway.app) ga kiring.
2. "New Project" → "Deploy from GitHub repo" → `Muhabbatnoma` repongizni tanlang.
3. Loyiha yaratilgach, **"+ New"** tugmasini bosing → **"Database"** → **"Add PostgreSQL"** ni tanlang.
   Bu — eng muhim qadam. Postgres qo'shilgach, Railway avtomatik ravishda
   sizning asosiy service'ingizga `DATABASE_URL` degan o'zgaruvchini ulaydi.
4. Boshqa hech qanday Variables kiritishning **hojati yo'q** — parollar va
   maxfiy kalit kod ichida allaqachon yozilgan.

## 4-qadam — Tekshirish

1. Asosiy service'ga (Muhabbatnoma) qayting → "Deployments" bo'limida yashil
   "Active" yozuvi chiqishi kerak (qizil "Crashed" emas).
2. Agar hali ham "Crashed" chiqsa — "Deploy Logs" ni oching, xatolik matnini
   skrinshot qiling.
3. "Settings" → "Generate Domain" tugmasini bosing — sizga ochiladigan
   havola beriladi (masalan `https://muhabbatnoma-production.up.railway.app`).

## Fayllar haqida

Rasm, PDF va jadval fayllari (xotiralar bo'limida, 8MB gacha) va ovozli xabarlar
to'g'ridan-to'g'ri PostgreSQL bazasiga saqlanadi — alohida fayl sifatida serverda
saqlanmaydi.

## Kelajakda fon rasmi qo'shish

`app.html` faylida `--header-bg-image: none;` qatorini toping va
`none` o'rniga `url('rasm-manzili.jpg')` yozing.
