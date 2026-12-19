import { useEffect, useState } from 'react'
import { isMuted, onMuteChange, setMuted, unlockAudio } from '../audio/sfx'

export function MuteButton() {
  const [muted, set] = useState(isMuted)
  useEffect(() => {
    const off = onMuteChange(() => set(isMuted()))
    return () => {
      off()
    }
  }, [])
  return (
    <button
      className="icon-btn"
      aria-label={muted ? 'Unmute' : 'Mute'}
      aria-pressed={muted}
      onClick={() => {
        unlockAudio()
        setMuted(!muted)
      }}
    >
      {muted ? '🔇' : '🔊'}
    </button>
  )
}
