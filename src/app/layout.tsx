import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "IndexPilot – Google Indexing & SEO Monitor",
};

/** Applies the saved theme before first paint to avoid a light/dark flash. */
const themeScript = `try{var s=JSON.parse(localStorage.getItem('indexpilot.ui.v1'));if(s&&s.theme)document.documentElement.dataset.theme=s.theme}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
