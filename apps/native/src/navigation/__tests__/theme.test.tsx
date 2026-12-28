import { ThemeProvider, useTheme } from "@react-navigation/native";
import { render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { navigationTheme, tabBarLayout, tabScreenLayout } from "../theme";

const Glass = ({ of }: { of: string }) => (
  <Text>{`${of}: ${useTheme().dark ? "dark" : "light"}`}</Text>
);

it("draws dark glass on the navy headers and light glass on the tab bar", async () => {
  await render(
    <ThemeProvider value={navigationTheme}>
      <Glass of="header" />
      {tabBarLayout({
        children: (
          <>
            <Glass of="tab bar" />
            {tabScreenLayout({ children: <Glass of="header in a tab" /> })}
          </>
        ),
      })}
    </ThemeProvider>
  );

  expect(screen.getByText("header: dark")).toBeTruthy();
  expect(screen.getByText("tab bar: light")).toBeTruthy();
  expect(screen.getByText("header in a tab: dark")).toBeTruthy();
});
