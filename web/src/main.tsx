import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import { Engines } from './Settings'
import type { Doctor } from '../../shared/contracts'
import './style.css'
function App() {
  const [info, set] = useState<Doctor>()
  return (
    <main className="p-8 row">
      <h2>ProtoFlow Studio</h2>
      <Engines info={info} update={set} />
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
