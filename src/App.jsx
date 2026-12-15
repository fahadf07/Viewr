import { useRoom } from './hooks/useRoom.js';
import Lobby from './components/Lobby.jsx';
import RoomView from './components/RoomView.jsx';

export default function App() {
  const room = useRoom();

  if (room.booting) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-white/40">Rejoining your room…</div>
    );
  }
  if (!room.session) return <Lobby onCreate={room.create} onJoin={room.join} />;
  // key: a fresh room code remounts everything (and a new player) — never re-keyed otherwise.
  return <RoomView key={room.session.code} room={room} />;
}
