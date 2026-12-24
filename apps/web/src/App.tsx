import { GameBoard } from './components/GameBoard';
import { HomeSetupScreen } from './components/HomeSetupScreen';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import { RulebookModal } from './components/RulebookModal';
import { ScreenTransitionShell } from './components/ScreenTransitionShell';
import { useGameStore } from './store/gameStore';
import { resolveAppScreen, type AppScreen } from './utils/screenTransition';

export function App() {
  const gameState = useGameStore((s) => s.gameState);
  const showOnlineLobby = useGameStore((s) => s.showOnlineLobby);
  const targetScreen = resolveAppScreen(Boolean(gameState), showOnlineLobby);

  const canRenderScreen = (screen: AppScreen) => {
    if (screen === 'game') return Boolean(gameState);
    return true;
  };

  const renderScreen = (screen: AppScreen) => {
    if (screen === 'game' && gameState) {
      return <GameBoard state={gameState} />;
    }
    if (screen === 'lobby') {
      return <OnlineLobbyScreen />;
    }
    return <HomeSetupScreen />;
  };

  return (
    <>
      <ScreenTransitionShell
        targetScreen={targetScreen}
        canRenderScreen={canRenderScreen}
        renderScreen={renderScreen}
      />
      <RulebookModal />
    </>
  );
}
