# Scanimo

A document scanner that runs in the browser. Scans are stored on the device (IndexedDB, through Dexie).
"Scan with AI" sends the chosen pages to Google Gemini with your own key, which you paste in Settings. Never commit a key.

Scan with AI can:

- **Rebuild this page**: the same text with the same look
- **Put it in a template**: handwriting becomes a letter, report or list
- **Copy its format**: the look of a paper, for your own text (saved in Settings, My templates)
- **Make copies**: one page and a list of names, one copy for each name

    npm install
    npm run dev      # http://localhost:5173
    npm run build    # makes the dist folder

The camera needs `localhost` or HTTPS.
