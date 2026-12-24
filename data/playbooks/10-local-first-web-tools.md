# 10. Local-First Web Tools and Offline PWA Studios

Build Jellykit-grade, 100%-browser-local utility studios: instant load, zero file uploads, private on-device compute, shareable presets, cross-tool handoff, and offline resilience.

## 1. Local-First Privacy and Worker Architecture
1. **100% On-Device Execution:** Process images, audio, PDFs, encryption, and data transforms strictly in browser memory with zero backend upload; state clearly "Processed locally on your device".
2. **Off-Main-Thread Compute:** Run heavy pixel filters, compression, hashing, and WASM codecs inside Web Workers using `Transferable` `ArrayBuffer`s (`worker.postMessage(buf, [buf])`) to maintain `60fps` UI controls.
3. **Strict Memory Hygiene:** Cap canvas/bitmap dimensions (`<= 4096px` mobile, `<= 8192px` desktop) and immediately call `URL.revokeObjectURL(url)` plus `bitmap.close()` after export or swap to avoid mobile OOM crashes.

## 2. HTML5 Canvas Image Processing
1. **EXIF-Safe Decode:** Always decode user files via `await createImageBitmap(file, { imageOrientation: "from-image" })` so phone photos keep correct orientation.
2. **Tuned Blob Export:** Encode with `OffscreenCanvas.convertToBlob({ type, quality })` or `canvas.toBlob(cb, mime, quality)` across WebP/PNG/JPEG, surfacing exact before/after size (`KB` and `%` delta).
3. **Three Input Paths:** Wire file picker, full-panel drag-and-drop (`dragover`/`drop` with focus ring), and direct clipboard paste (`window.addEventListener("paste", ...)`).

## 3. Web Crypto API (CSPRNG and AES-256-GCM)
1. **CSPRNG Everywhere:** Generate every password, key, salt, IV, and token using `crypto.getRandomValues(new Uint8Array(n))`; hard-ban `Math.random()` for secrets or IDs.
2. **PBKDF2 + AES-256-GCM Encryption:** Derive `256-bit` keys with `PBKDF2` (`>= 600,000` iterations, `SHA-256`, fresh `16-byte` random salt) and encrypt via `AES-GCM` with a fresh `12-byte` random IV per encryption (NEVER reuse an IV under the same key):
```js
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintextBytes);
```

## 4. Web Audio API Synthesis and Recording
1. **User-Gesture Unlock and Cleanup:** Create/resume `AudioContext` inside a click/keydown event; on stop disconnect nodes and call `stream.getTracks().forEach((t) => t.stop())` to release hardware mic access immediately.
2. **Codec Negotiation and DSP:** Probe `MediaRecorder.isTypeSupported()` in order (`audio/webm;codecs=opus`, `audio/mp4`, `audio/ogg;codecs=opus`) and use `AudioWorklet` (never deprecated `ScriptProcessorNode`) for live meters/synthesis.

## 5. Persistence, URL-Hash Presets, and Cross-Tool Piping
1. **Tiered Local Persistence:** Store lightweight preferences (`< 50KB`) in versioned `localStorage` keys inside `try/catch` (handles private mode and `QuotaExceededError`); store binary blobs and project history (`> 100KB`) in `IndexedDB`.
2. **URL-Hash Shareable Presets:** Serialize tool parameters to `location.hash` (`#v1=<base64url>`) so presets share via link without leaking user settings into HTTP access logs.
3. **Cross-Tool Data Piping:** Provide direct one-click handoff ("Open in Compressor / Converter / Palette") backed by an `IndexedDB` handoff store + `BroadcastChannel` so output from Tool A loads into Tool B in `< 50ms` with zero re-upload.

## 6. Offline-First PWA (`manifest.webmanifest` + Service Worker)
1. **Manifest Contract:** Serve `/manifest.webmanifest` with `name`, `short_name`, `start_url`, `display: "standalone"`, `background_color`, `theme_color`, and `192x192` + `512x512` PNG/maskable icons.
2. **Versioned Service Worker (`sw.js`):** Precache core HTML/CSS/JS/WASM shell under a versioned cache name (`studio-v1.0.0`), serve cache-first for immutable assets, stale-while-revalidate for navigation, and delete old caches inside `activate`:
```js
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
```
3. **Offline Verification:** Confirm full tool workflow succeeds in DevTools `Network -> Offline` mode after first load.
