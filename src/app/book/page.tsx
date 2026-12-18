import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import Lobby from "./lobby";

export const metadata: Metadata = {
  title: "Sportsbook",
  description: "Every league on Polymarket at live prices, from the NFL to the Premier League: bet $1,000 of pretend money next to the paper bot and follow both records.",
};

export default function BookPage() {
  return (
    <>
      <PageHeader title="Sportsbook">
        Every league on Polymarket at live prices, with the paper bot&apos;s money where it has some. $1,000 of pretend money, no real orders.
      </PageHeader>
      <Lobby />
    </>
  );
}
