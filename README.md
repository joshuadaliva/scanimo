# Scanimo

A document scanner that runs in the browser. Scans are stored on the device (IndexedDB, through Dexie).
"Scan with AI" sends the chosen pages to Google Gemini with your own key, which you paste in Settings. Never commit a key.

    npm install
    npm run dev      # http://localhost:5173
    npm run build    # makes the dist folder
    npm test         # logic: shadows, signatures, eraser, AI queue
    npm run test:e2e # the real screens in a phone-sized browser (first time: npx playwright install chromium)

The camera needs `localhost` or HTTPS.
