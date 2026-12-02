import type { Metadata } from "next";
import PageHeader from "@sports/ui/page-header";
import PicksView from "./picks-view";

export const metadata: Metadata = {
  title: "Game picks",
  description: "A pick for every game and the reasons behind it: the market price, our ratings, rest and tired legs, last game, form, home floor and who is out, each with what it has measured to be worth.",
};

export default function PicksPage() {
  return (
    <>
      <PageHeader title="Game picks">A pick for every game and why: the market price, our ratings, rest and tired legs, last game, form, home floor and who is out. Each reason says what it has measured to be worth.</PageHeader>
      <PicksView />
    </>
  );
}
