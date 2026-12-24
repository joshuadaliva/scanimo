import { createRoot } from 'react-dom/client'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import { applyTheme } from './theme'
import Library from './screens/Library'
import Camera from './screens/Camera'
import Crop from './screens/Crop'
import Filters from './screens/Filters'
import Document from './screens/Document'
import Settings from './screens/Settings'

applyTheme()

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <Routes>
      <Route path="/" element={<Library />} />
      <Route path="/camera" element={<Camera />} />
      <Route path="/crop" element={<Crop />} />
      <Route path="/filters" element={<Filters />} />
      <Route path="/doc/:id" element={<Document />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </HashRouter>,
)
