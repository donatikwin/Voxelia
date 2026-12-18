import type { Metadata } from 'next';
import GameView from '@/ui/GameView';

// Редактор города. Пока открыт всем локально; перед выкладкой — вход админа и проверка правок на сервере.
export const metadata: Metadata = { title: 'Voxelia • Редактор', robots: { index: false, follow: false } };

export default function EditorPage() {
  return <GameView mode="editor" />;
}
