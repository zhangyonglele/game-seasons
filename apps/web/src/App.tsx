import { GameBoard } from './components/GameBoard';
import { HomeSetupScreen } from './components/HomeSetupScreen';
import { OnlineLobbyScreen } from './components/OnlineLobbyScreen';
import { RulebookModal } from './components/RulebookModal';
import { useGameStore } from './store/gameStore';

export function App() {
  const gameState = useGameStore((s) => s.gameState);
  const showOnlineLobby = useGameStore((s) => s.showOnlineLobby);

  return (
    <>
      {gameState ? (
        <GameBoard state={gameState} />
      ) : showOnlineLobby ? (
        <OnlineLobbyScreen />
      ) : (
        <HomeSetupScreen />
      )}
      <RulebookModal />
    </>
  );
}
