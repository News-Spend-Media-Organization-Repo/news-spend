import { createContext, type ReactNode, useContext } from "react";
import {
  Pressable,
  type PressableProps,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";

type SearchFieldContextValue = {
  value: string;
  onChange?: (value: string) => void;
};

type SearchFieldProps = {
  children?: ReactNode;
  value: string;
  onChange?: (value: string) => void;
  className?: string;
};

type GroupProps = {
  children?: ReactNode;
  className?: string;
};

type InputProps = TextInputProps & { className?: string };

type ClearButtonProps = PressableProps & {
  accessibilityLabel?: string;
  className?: string;
  iconProps?: { color?: string; size?: number };
};

const SearchFieldContext = createContext<SearchFieldContextValue>({
  value: "",
});

export function SearchField({
  children,
  value,
  onChange,
  className,
}: SearchFieldProps) {
  return (
    <SearchFieldContext.Provider value={{ value, onChange }}>
      <View className={className}>{children}</View>
    </SearchFieldContext.Provider>
  );
}

SearchField.Group = ({ children, className }: GroupProps) => (
  <View className={className}>{children}</View>
);

SearchField.SearchIcon = () => null;

SearchField.Input = ({ className, ...props }: InputProps) => {
  const { value, onChange } = useContext(SearchFieldContext);
  return (
    <TextInput
      {...props}
      className={className}
      onChangeText={onChange}
      value={value}
    />
  );
};

SearchField.ClearButton = ({
  accessibilityLabel = "Clear search",
  className,
  iconProps: _iconProps,
  ...props
}: ClearButtonProps) => {
  const { value, onChange } = useContext(SearchFieldContext);
  if (value.length === 0) {
    return null;
  }
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      className={className}
      {...props}
      onPress={() => onChange?.("")}
    >
      <Text>Clear</Text>
    </Pressable>
  );
};
