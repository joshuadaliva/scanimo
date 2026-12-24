// Puts opencv.js in /public so the scanner worker can load it (and the app can cache it for offline use).
import { copyFileSync, mkdirSync } from 'node:fs'

mkdirSync('public', { recursive: true })
copyFileSync('node_modules/@techstark/opencv-js/dist/opencv.js', 'public/opencv.js')
