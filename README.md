# EyeSense

**Gaze-based assistive communication for people with physical limitations — using only a standard camera.**

EyeSense lets a user type, speak pre-set phrases, describe their surroundings and call a caregiver for help using only their eyes. It runs in any modern browser as a Progressive Web App and as a native Android app, with a separate caregiver app that receives SOS alerts with the user's location.

Developed as a TÜBİTAK 2209-A supported graduation project at İstinye University, Department of Computer Engineering (2025–2026).

**▶ [Try the live web app](https://eyesense-backend.onrender.com/web/eyesense-web.html)** · **⬇ [Download the Android apps (APK)](https://github.com/selvisyn/Eyesense/releases/latest)**

The web app works in Chrome or Edge on a computer with a webcam. The first load can take up to a minute while the free server wakes up.

> 🇹🇷 Türkçe özet için [aşağıya](#türkçe-özet) bakın.

| Gaze accuracy | Response time | Frame rate | Extra hardware |
| --- | --- | --- | --- |
| ~1 cm in good conditions, 1.7 cm on average | ~190 ms | 25–30 fps | None |

## Screenshots

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/start.jpg" width="200" alt="Start screen"><br><sub>Start</sub></td>
    <td align="center"><img src="docs/screenshots/calibration.jpg" width="200" alt="Calibration"><br><sub>Calibration</sub></td>
    <td align="center"><img src="docs/screenshots/menu.jpg" width="200" alt="Main menu"><br><sub>Main menu</sub></td>
    <td align="center"><img src="docs/screenshots/keyboard.jpg" width="200" alt="Gaze keyboard"><br><sub>Gaze keyboard</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/phrase-board.jpg" width="200" alt="Phrase board"><br><sub>Phrase board</sub></td>
    <td align="center"><img src="docs/screenshots/quick-message.jpg" width="200" alt="Quick message and SOS"><br><sub>Quick message / SOS</sub></td>
    <td align="center"><img src="docs/screenshots/whats-around-me.jpg" width="200" alt="What's around me"><br><sub>What's around me? (Turkish UI)</sub></td>
    <td align="center"><img src="docs/screenshots/caregiver-panel.jpg" width="200" alt="Caregiver app"><br><sub>Caregiver app</sub></td>
  </tr>
</table>

---

## Features

- **Personal calibration** — 25-point calibration on web (9 or 17 on mobile) builds a gaze model for each user in under 30 seconds.
- **Dwell and blink selection** — looking at a button for 1.2 s (web) or 2 s (mobile) selects it; a blink gives a fast selection and a double blink goes back.
- **Iris scrolling** — looking at the top or bottom edge of the screen scrolls the page.
- **Virtual keyboard and phrase board** — a hierarchical keyboard designed for gaze input, plus ready-made phrases, both read aloud with text-to-speech.
- **AI scene description and OCR** — describes the camera view and reads printed text aloud (Gemini API, COCO-SSD, Tesseract.js).
- **SOS and caregiver app** — one gaze sends a push notification with GPS location to the registered caregiver through Firebase Cloud Messaging.
- **Accessibility-first interface** — eye, touch or combined input; high contrast, large text and night themes; adjustable dwell time; Turkish and English.

## How it works

```mermaid
flowchart LR
    A[Camera] --> B[MediaPipe FaceMesh<br/>468 landmarks + iris]
    B --> C[Polynomial features<br/>+ ridge regression]
    C --> D[Gaze point on screen]
    D --> E[Dwell / blink logic]
    E --> F[Keyboard, phrases, TTS]
    E --> G[AI vision / OCR]
    E --> H[SOS]
    G -->|/api/vision, /api/ocr| S[(Node.js backend)]
    H -->|/api/notify-caregiver| S
    S -->|Firebase Admin SDK| I[Caregiver app<br/>push notification + location]
```

1. **MediaPipe FaceMesh** finds 468 facial landmarks and the iris centres in each video frame.
2. The iris position is normalised relative to the eye corners, which makes the mapping tolerant of small head movements.
3. During calibration the user looks at known points on the screen. A **degree-2 polynomial ridge regression** model learns how iris positions map to screen coordinates.
4. **Eye Aspect Ratio (EAR)** separates intentional blinks from normal ones.
5. Video is processed on the device and never stored. Only the optional AI features and SOS alerts use the network.

## Test results

The system was tested with 20 participants aged 20–67, under different lighting and head-movement conditions.

| Condition | Average deviation | Calibration success |
| --- | --- | --- |
| Good lighting, stable head | 0.7–1.1 cm | 100% (10/10) |
| All conditions (incl. poor lighting, head movement) | 1.7 cm | — |

Accuracy drops with poor lighting and large head movements; adaptive recalibration is the main planned improvement. All participants were able-bodied; a study with users with disabilities is the next step.

## Tech stack

| Area | Technologies |
| --- | --- |
| Frontend | HTML, CSS, JavaScript, Progressive Web App |
| Computer vision and AI | MediaPipe FaceMesh, TensorFlow.js COCO-SSD, Tesseract.js, Gemini API |
| Mobile | Capacitor (Android), Text-to-Speech, Push and Local Notifications |
| Backend | Node.js, Express, deployed on Render |
| Cloud | Firebase Cloud Messaging, Firestore |

## Project structure

```
├── public/
│   ├── eyesense.html / .js / .css   # Mobile (Capacitor) user app
│   ├── caregiver.html / .css        # Caregiver app
│   ├── firebase-messaging-sw.js     # Push notification service worker
│   └── web/
│       ├── eyesense-web.*           # Web (PWA) user app
│       └── caregiver-web.html       # Web caregiver app
├── android/                         # Capacitor Android project
├── server.js                        # Express backend: tokens, notifications, AI proxy
└── capacitor.config.json
```

## Getting started

### Backend

Requires Node.js 18 or later.

```bash
npm install
npm start
```

Set these environment variables on Render or in your shell (`.env.example` lists them):

| Variable | Purpose |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase service account JSON, as a single line |
| `GEMINI_KEY_VISION` | Gemini API key for scene description |
| `GEMINI_KEY_OCR` | Gemini API key for text reading |
| `PORT` | Optional, defaults to 3000 |

The server limits each IP to 15 AI requests and 10 SOS notifications per minute, and only accepts browser requests from EyeSense's own pages and the Android app.

The server also serves the files in `public/`, so the web app is available at `http://localhost:3000/web/eyesense-web.html`. The camera needs `localhost` or HTTPS.

### Android app

```bash
npx cap sync android
npx cap open android
```

Then build and run from Android Studio. Push notifications need your own `google-services.json` from Firebase in `android/app/`.

Ready-made APKs for the user app and the caregiver app are on the [Releases page](https://github.com/selvisyn/Eyesense/releases/latest).

## Future work

- On-device vision model so AI features work offline
- Adaptive recalibration for changing light and head position
- Predictive text and smart-home control by gaze
- User study with people with motor disabilities

## License

Released under the [MIT License](LICENSE).

## Author

**Selvinaz Sayın** — [LinkedIn](https://www.linkedin.com/in/selvinaz-sayin) · [GitHub](https://github.com/selvisyn)

Supervisor: Assoc. Prof. Bahman Arasteh Abbasabad

---

## Türkçe özet

EyeSense, fiziksel kısıtı olan kişilerin yalnızca gözleriyle yazı yazmasını, hazır cümleleri sesli okutmasını, çevresini tanımlatmasını ve bakım verenine acil durum bildirimi göndermesini sağlayan bir yardımcı iletişim sistemidir. Ek donanım gerektirmez, standart bir kamerayla çalışır.

- **Platformlar:** Tarayıcıda çalışan PWA, Android uygulaması ve ayrı bir bakım veren uygulaması
- **Yöntem:** MediaPipe FaceMesh ile iris takibi, polinom ridge regression ile kişiye özel kalibrasyon, EAR ile göz kırpma algılama
- **Yapay zekâ:** Gemini API ile sahne tanımlama ve metin okuma, COCO-SSD ile nesne tanıma
- **Sonuçlar:** 20–67 yaş arası 20 katılımcıyla test edildi; uygun koşullarda kalibrasyon başarısı %100, sapma yaklaşık 1 cm
- **Canlı demo:** [Web uygulamasını dene](https://eyesense-backend.onrender.com/web/eyesense-web.html) (ilk açılış bir dakika kadar sürebilir)
- **Android:** [APK'ları indir](https://github.com/selvisyn/Eyesense/releases/latest) (kullanıcı ve refakatçi uygulamaları)
- **Destek:** TÜBİTAK 2209-A, İstinye Üniversitesi Bilgisayar Mühendisliği (2025–2026)
