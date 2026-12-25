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
import AiSetup from './screens/AiSetup'
import AiRun from './screens/AiRun'
import AiCompare from './screens/AiCompare'
import AiEdit from './screens/AiEdit'
import Templates from './screens/Templates'
import CopyFormat from './screens/CopyFormat'
import AddText from './screens/AddText'
import FillRun from './screens/FillRun'
import MadeCheck from './screens/MadeCheck'
import Merge from './screens/Merge'

applyTheme()

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <Routes>
      <Route path="/" element={<Library />} />
      <Route path="/camera" element={<Camera />} />
      <Route path="/crop" element={<Crop />} />
      <Route path="/filters" element={<Filters />} />
      <Route path="/doc/:id" element={<Document />} />
      <Route path="/ai/:id" element={<AiSetup />} />
      <Route path="/ai/:id/run" element={<AiRun />} />
      <Route path="/compare/:pageId" element={<AiCompare />} />
      <Route path="/edit/:pageId" element={<AiEdit />} />
      <Route path="/templates" element={<Templates />} />
      <Route path="/template/:id" element={<Templates />} />
      <Route path="/format/:pageId" element={<CopyFormat />} />
      <Route path="/write/:formatId" element={<AddText />} />
      <Route path="/fill" element={<FillRun />} />
      <Route path="/made/:pageId" element={<MadeCheck />} />
      <Route path="/merge/:pageId" element={<Merge />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </HashRouter>,
)
