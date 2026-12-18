import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { adminFromCookies } from '@/server/adminSession';
import EditorShell from '@/ui/EditorShell';

// Редактор города. Сервер отдаёт страницу только админу, вошедшему с кодом из приложения (aal2);
// иначе — на /login. Каждую правку /api/world/action проверяет заново.
export const metadata: Metadata = { title: 'Voxelia • Редактор', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function EditorPage() {
  const admin = await adminFromCookies();
  if (!admin.ok) redirect('/login');
  return <EditorShell />;
}
