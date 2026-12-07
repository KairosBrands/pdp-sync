import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Inter, Poppins } from 'next/font/google';
import '../styles.css';

// Kyle's mock: Poppins titles, Inter body. next/font serves both from the Studio itself.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const poppins = Poppins({ subsets: ['latin'], weight: ['500', '600', '700'], variable: '--font-poppins' });

// No title here: each screen names the tab itself (PageHeader), and a title here would win after every click.
export const metadata: Metadata = { robots: { index: false, follow: false } };

// The page background each person picked in the sidebar, set before the first paint so it never flashes. Navy (the
// client's look) unless they picked White. Kept in their browser only, so it costs no request.
const PAGE = `try{document.documentElement.dataset.page=localStorage.getItem('pdp-studio-page')==='white'?'white':'navy'}catch(e){document.documentElement.dataset.page='navy'}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: the script above adds data-page to <html> before React takes over.
    <html lang="en" className={`${inter.variable} ${poppins.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PAGE }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
