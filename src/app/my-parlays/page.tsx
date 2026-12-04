import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import MyParlaysView from "./my-parlays-view";

export const metadata: Metadata = {
  title: "My parlays",
  description: "Enter a parlay you made and follow its games live, leg by leg: the score, whether each leg is covering, and what it pays. Saved on your device only.",
};

export default function MyParlaysPage() {
  return (
    <>
      <PageHeader title="My parlays">
        Enter a parlay you made and follow its games live: the score, whether each leg is covering, and what the slip pays. College basketball, NBA, NFL and college football.
      </PageHeader>
      <MyParlaysView />
    </>
  );
}
