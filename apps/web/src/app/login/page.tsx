import type { Metadata } from 'next';
import AdminLogin from '@/ui/AdminLogin';

export const metadata: Metadata = { title: 'Вход', robots: { index: false, follow: false } };

export default function LoginPage() {
  return <AdminLogin />;
}
