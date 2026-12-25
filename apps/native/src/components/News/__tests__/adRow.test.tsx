import { fireEvent, render, screen } from "@testing-library/react-native";
import { View } from "react-native";
import { AdRow } from "../AdRow";

const layout = (height: number) => ({ nativeEvent: { layout: { height } } });

describe("AdRow", () => {
  it("drops its line when there is no ad, and brings it back with one", async () => {
    await render(
      <AdRow line={<View testID="line" />}>
        <View />
      </AdRow>
    );
    const content = screen.getByTestId("ad-row-content");
    expect(screen.getByTestId("line")).toBeTruthy();

    await fireEvent(content, "layout", layout(0));
    expect(screen.queryByTestId("line")).toBeNull();

    await fireEvent(content, "layout", layout(145));
    expect(screen.getByTestId("line")).toBeTruthy();
  });
});
