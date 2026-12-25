import { NavigationContext } from "@react-navigation/core";
import { render } from "@testing-library/react-native";
import { useHeaderSearch } from "../useHeaderSearch";

const setOptions = jest.fn();
const addListener = jest.fn((_event: string, _listener: unknown) => jest.fn());
const navigation = { setOptions, addListener } as never;

let setText: (text: string) => void;

function Search(props: { onChange: () => void; onSubmit: () => void }) {
  setText = useHeaderSearch({ placeholder: "Search news", ...props });
  return null;
}

const tree = (onChange = jest.fn(), onSubmit = jest.fn()) => (
  <NavigationContext.Provider value={navigation}>
    <Search onChange={onChange} onSubmit={onSubmit} />
  </NavigationContext.Provider>
);

const field = () => setOptions.mock.calls[0]?.[0].headerSearchBarOptions;

describe("useHeaderSearch", () => {
  beforeEach(() => jest.clearAllMocks());

  it("passes on what is typed to the latest handlers, set up once", async () => {
    const onChange = jest.fn();
    const onSubmit = jest.fn();
    const { rerender } = await render(tree());
    await rerender(tree(onChange, onSubmit));

    field().onChange({ nativeEvent: { text: "naira" } });
    field().onSearchButtonPress();

    expect(setOptions).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("naira");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("keeps the page below the header", async () => {
    await render(tree());

    expect(setOptions.mock.calls[0]?.[0].headerTransparent).toBe(false);
  });

  it("clears the results when the search is cancelled", async () => {
    const onChange = jest.fn();
    await render(tree(onChange));

    field().onCancelButtonPress();

    expect(onChange).toHaveBeenCalledWith("");
  });

  it("fills in a recent search", async () => {
    await render(tree());
    const command = jest.fn();
    field().ref.current = { setText: command };

    setText("naira");

    expect(command).toHaveBeenCalledWith("naira");
  });

  it("raises the keyboard on arriving, but not on coming back", async () => {
    await render(tree());
    const focus = jest.fn();
    field().ref.current = { focus };
    const arrive = addListener.mock.calls[0]?.[1] as (event: object) => void;

    arrive({ data: { closing: false } });
    arrive({ data: { closing: false } });

    expect(focus).toHaveBeenCalledTimes(1);
  });
});
