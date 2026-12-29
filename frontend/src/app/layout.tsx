import type { Metadata } from "next";
import "@/styles/global.css";

export const metadata: Metadata = {
  title: "DigiBarber — sua agenda, no site e no WhatsApp",
  description:
    "Uma agenda simples para barbearias, com agendamento online e atendimento pelo WhatsApp.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
