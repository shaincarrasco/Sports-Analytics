import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import ParlaysClient from "./parlays-client";

export const metadata: Metadata = {
  title: "Parlay advisor",
  description: "Sportsbook prices checked against Polymarket, game by game: picks priced above fair, parlays built only from them, and a slip checker that names the weakest leg.",
};

export default function ParlaysPage() {
  return (
    <>
      <PageHeader title="Parlay advisor">Sportsbook prices checked against Polymarket, live. A pick shows up only when the book pays more than the market says it should.</PageHeader>
      <ParlaysClient />
    </>
  );
}
