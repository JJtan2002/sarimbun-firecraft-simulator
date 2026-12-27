import React from 'react';
import { HudOverlay } from './components/ui/HudOverlay';
import { FirecraftScene } from './scenes/FirecraftScene';
import { LobbyScene } from './scenes/LobbyScene';
import { useSimStore } from './store/useSimStore';

export const App: React.FC = () => {
  const stage = useSimStore((s) => s.stage);

  return (
    <main className="app-shell">
      {stage === 'lobby' ? <LobbyScene /> : <FirecraftScene />}
      <HudOverlay />
    </main>
  );
};

export default App;
