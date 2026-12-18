/**
 * EyeSense — Render Backend (Node.js / Express)
 * Token'lar Firestore'da kalici saklanir
 */

const express = require('express');
const cors    = require('cors');
const admin   = require('firebase-admin');
const path    = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

let firebaseReady = false;
let db = null;

try {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT env yok');
  const sa = JSON.parse(raw);
  if (!sa.project_id) throw new Error('project_id yok');
  admin.initializeApp({ credential: admin.credential.cert(sa) });
  db = admin.firestore();
  firebaseReady = true;
  console.log('Firebase Admin hazir:', sa.project_id);
} catch (err) {
  console.error('Firebase baslatma hatasi:', err.message);
}

// Render bir proxy arkasında çalışır; gerçek istemci IP'si için gerekli
app.set('trust proxy', 1);

// Sadece EyeSense'in kendi sayfaları ve Android uygulaması tarayıcıdan istek atabilir
const ALLOWED_ORIGINS = [
  'https://eyesense-backend.onrender.com',
  'https://selvisyn.github.io',
  'https://localhost',      // Capacitor Android
  'capacitor://localhost',
  'http://localhost'
];
app.use(cors({
  origin(origin, cb) {
    // Origin başlığı olmayan istekler (aynı sayfa, yerel uygulama) serbest
    if (!origin) return cb(null, true);
    const ok = ALLOWED_ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin);
    cb(null, ok);
  }
}));

// Kamera görüntüsü base64 olarak geldiği için yapay zekâ uç noktalarına daha büyük sınır
app.use(['/api/vision', '/api/ocr'], express.json({ limit: '2mb' }));
app.use(express.json({ limit: '50kb' }));

// Basit IP tabanlı istek sınırı (bellek içi). Gemini anahtarının ve bildirimlerin kötüye kullanılmasını önler.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => hits.clear(), windowMs).unref();
  return (req, res, next) => {
    const key = req.ip;
    const count = (hits.get(key) || 0) + 1;
    hits.set(key, count);
    if (count > max) {
      return res.status(429).json({ error: 'Cok fazla istek, lutfen biraz sonra tekrar deneyin' });
    }
    next();
  };
}
const aiLimiter     = rateLimit({ windowMs: 60_000, max: 15 });
const notifyLimiter = rateLimit({ windowMs: 60_000, max: 10 });
const tokenLimiter  = rateLimit({ windowMs: 60_000, max: 20 });

/* ── Statik dosyalar: public/ klasörü ── */
app.use(express.static(path.join(__dirname, 'public')));

app.use((req, _res, next) => {
  console.log(new Date().toISOString(), req.method, req.path);
  next();
});

app.get('/', (_req, res) => {
  res.json({ status: 'ok', service: 'EyeSense Notifier', firebaseReady, ts: new Date().toISOString() });
});

// ── TOKEN KAYIT ──
app.post('/api/register-token', tokenLimiter, async (req, res) => {
  const { contactId, token, deviceLabel } = req.body;
  if (contactId === undefined || contactId === null || !token) {
    return res.status(400).json({ error: 'contactId ve token gerekli' });
  }

  console.log('Token kayit istegi alindi, contactId:', contactId);

  try {
    if (db) {
      const oldSnap = await db.collection('fcm_tokens')
        .where('contactId', '==', String(contactId)).get();
      if (!oldSnap.empty) {
        const deletes = oldSnap.docs.map(d => d.ref.delete());
        await Promise.all(deletes);
        console.log('Eski tokenlar silindi, adet:', oldSnap.size);
      }

      const docId = String(contactId) + '_' + token.slice(-16);
      console.log('Firestore yaziliyor, docId:', docId);
      await db.collection('fcm_tokens').doc(docId).set({
        contactId: String(contactId),
        token,
        deviceLabel: deviceLabel || 'Refakatci Cihazi',
        updatedAt: new Date().toISOString()
      });
      console.log('Token Firestore kaydedildi OK, contactId:', contactId);
    } else {
      console.log('HATA: db null, Firestore baglantisi yok');
    }
    res.json({ success: true, contactId, stored: !!db });
  } catch (err) {
    console.error('Token kayit HATASI:', err.code, err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── TOKEN LİSTESİ ──
// ── BİLDİRİM GÖNDER ──
// - notification objesi yok → Capacitor pushNotificationReceived tetiklenir
// - konum kontrolü daha güvenli (null/undefined/NaN hepsi kontrol ediliyor)
// - android.notification ile bildirim görünümü sağlanıyor
app.post('/api/notify-caregiver', notifyLimiter, async (req, res) => {
  const { message, contactName = 'Refakatci', contactId, fcmToken, location, timestamp, lang = 'tr' } = req.body;
  if (!message) return res.status(400).json({ error: 'message gerekli' });

  const tokens = new Set();
  if (fcmToken) tokens.add(fcmToken);

  if (db && contactId !== undefined) {
    try {
      // Normal contactId (APK)
      const snap = await db.collection('fcm_tokens').where('contactId', '==', String(contactId)).get();
      snap.forEach(doc => tokens.add(doc.data().token));
      console.log('Firestore token sayisi contactId', contactId, ':', snap.size);
      // Web contactId (_web suffix)
      const snapWeb = await db.collection('fcm_tokens').where('contactId', '==', String(contactId) + '_web').get();
      snapWeb.forEach(doc => tokens.add(doc.data().token));
      console.log('Firestore token sayisi contactId', contactId + '_web', ':', snapWeb.size);
    } catch (err) {
      console.error('Firestore okuma hatasi:', err.message);
    }
  }

  console.log('Toplam token sayisi:', tokens.size, '| mesaj:', message);

  if (!firebaseReady) {
    return res.json({ success: true, mode: 'log-only', message, tokenCount: tokens.size });
  }
  if (tokens.size === 0) {
    return res.json({ success: true, mode: 'no-token', message, hint: 'Refakatci panelinde Baglana basin' });
  }

  const title = 'EyeSense — ' + contactName;
  const hasLocation = location &&
    location.lat !== undefined && location.lat !== null && location.lat !== '' &&
    location.lng !== undefined && location.lng !== null && location.lng !== '' &&
    !isNaN(Number(location.lat)) && !isNaN(Number(location.lng));

  const latStr = hasLocation ? String(location.lat) : '';
  const lngStr = hasLocation ? String(location.lng) : '';

  const base = {
    data: {
      title,
      message,
      body:  message,
      lat:   latStr,
      lng:   lngStr,
      ts:    timestamp || new Date().toISOString(),
      type:  'eyesense_qm'
    },
    android: {
      priority: 'high',
      notification: {
        title,
        body: message,
        sound: 'default'
      }
    },
    apns: { payload: { aps: { sound: 'default', badge: 1 } } }
  };

  const results = [], failures = [];
  for (const token of tokens) {
    try {
      const msgId = await admin.messaging().send({ ...base, token });
      results.push({ token: token.slice(-8), msgId });
      console.log('Gonderildi OK:', token.slice(-8));
    } catch (err) {
      failures.push({ token: token.slice(-8), error: err.message });
      console.error('Gonderi hatasi:', token.slice(-8), err.message);
      if (err.code === 'messaging/registration-token-not-registered' && db) {
        try {
          const snap = await db.collection('fcm_tokens').where('token', '==', token).get();
          snap.forEach(doc => doc.ref.delete());
          console.log('Gecersiz token silindi');
        } catch(_) {}
      }
    }
  }

  if (results.length > 0) {
    res.json({ success: true, sent: results.length, failed: failures.length, results });
  } else {
    res.status(500).json({ success: false, error: 'Tum tokenlar basarisiz', failures });
  }
});


// ── GEMINI PROXY — keyler sadece burada, client'a hiç çıkmaz ──

const GEMINI_KEY_VISION = process.env.GEMINI_KEY_VISION || '';
const GEMINI_KEY_OCR    = process.env.GEMINI_KEY_OCR    || '';

// İstemcinin seçebileceği modeller (public/eyesense.js içindeki GEMINI_MODELS ile aynı)
const ALLOWED_MODELS = new Set([
  'gemini-2.0-flash',
  'gemini-1.5-flash-001',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest'
]);

async function callGemini(key, model, payload) {
  if (!ALLOWED_MODELS.has(model)) throw Object.assign(new Error('Gecersiz model'), { status: 400 });
  if (!payload || typeof payload !== 'object') throw Object.assign(new Error('payload gerekli'), { status: 400 });
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error?.message || 'Gemini hata');
  return data;
}

app.post('/api/vision', aiLimiter, async (req, res) => {
  if (!GEMINI_KEY_VISION) return res.status(500).json({ error: 'GEMINI_KEY_VISION tanimlanmamis' });
  try {
    const data = await callGemini(GEMINI_KEY_VISION, req.body.model || 'gemini-2.0-flash', req.body.payload);
    res.json(data);
  } catch (err) {
    console.error('Vision proxy hata:', err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.post('/api/ocr', aiLimiter, async (req, res) => {
  if (!GEMINI_KEY_OCR) return res.status(500).json({ error: 'GEMINI_KEY_OCR tanimlanmamis' });
  try {
    const data = await callGemini(GEMINI_KEY_OCR, req.body.model || 'gemini-2.0-flash', req.body.payload);
    res.json(data);
  } catch (err) {
    console.error('OCR proxy hata:', err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log('EyeSense Backend dinliyor, port:', PORT, '| Firebase:', firebaseReady ? 'hazir' : 'log-only');
});
