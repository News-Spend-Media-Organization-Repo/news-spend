import { StackActions } from "@react-navigation/native";

/** Opens My tickets inside Discover from outside the Discover stack. */
export function openMyTicketsAction() {
  return StackActions.popTo("Tab", {
    screen: "Discover",
    params: { screen: "MyTickets", initial: false, pop: true },
  });
}
