import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '@/components/AppContext';

export const metadata: Metadata = {
  title: 'مكتبة كيان — نظام إدارة المكتبة والحسابات',
  description: 'Internal Library & Teacher Accounting System',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Baloo+Bhaijaan+2:wght@400;500;600;700;800&family=National+Park:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
