import type { Metadata } from "next";
import Link from "next/link";
import TeamPanel from "@/components/TeamPanel";
import Brand from "@/components/Brand";

export const metadata: Metadata = {
  title: "Equipe — DigiBarber",
  description: "Acesse a agenda e o expediente da equipe DigiBarber.",
};

export default function TeamPage() {
  return (
    <main className="team-page">
      <header className="demo-header container">
        <Brand />
        <Link className="demo-back" href="/">Voltar ao site</Link>
      </header>
      <TeamPanel />
    </main>
  );
}
