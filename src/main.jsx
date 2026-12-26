import { createRoot } from 'react-dom/client'
import { HashRouter, Navigate, Route } from 'react-router-dom'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import { registerSW } from 'virtual:pwa-register'
import { applyTheme } from './theme'
import { watchUpdates } from './updates'
import Screens from './components/Screens'
import Legal from './screens/Legal'
import Library from './screens/Library'
import Camera from './screens/Camera'
import Crop from './screens/Crop'
import Filters from './screens/Filters'
import Erase from './screens/Erase'
import Viewer from './screens/Viewer'
import Document from './screens/Document'
import Settings from './screens/Settings'
import AiSetup from './screens/AiSetup'
import AiRun from './screens/AiRun'
import AiCompare from './screens/AiCompare'
import AiEdit from './screens/AiEdit'

applyTheme()
watchUpdates(registerSW)

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <Screens>
      <Route path="/" element={<Library />} />
      <Route path="/camera" element={<Camera />} />
      <Route path="/crop" element={<Crop />} />
      <Route path="/filters" element={<Filters />} />
      <Route path="/erase" element={<Erase />} />
      <Route path="/view/:pageId" element={<Viewer />} />
      <Route path="/doc/:id" element={<Document />} />
      <Route path="/ai/:id" element={<AiSetup />} />
      <Route path="/ai/:id/run" element={<AiRun />} />
      <Route path="/compare/:pageId" element={<AiCompare />} />
      <Route path="/edit/:pageId" element={<AiEdit />} />
      <Route path="/privacy" element={<Legal />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Screens>
  </HashRouter>,
)
