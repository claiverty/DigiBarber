import type { Metadata } from "next";
import TeamPanel from "@/components/TeamPanel";

export const metadata: Metadata = {
  title: "Painel da barbearia — DigiBarber",
  description: "Gerencie agenda, equipe, serviços e integrações da barbearia DigiBarber.",
};

export default function TeamPage() {
  return (
    <main className="team-page">
      <TeamPanel />
    </main>
  );
}
