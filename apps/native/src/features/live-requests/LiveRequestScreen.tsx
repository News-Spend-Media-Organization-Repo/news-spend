import type { StaticScreenProps } from "@react-navigation/native";
import { useNavigation } from "@react-navigation/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { File as ExpoFile } from "expo-file-system";
import { useState } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSnapshot } from "valtio";
import { Button } from "#/components/heroui/button";
import { Screen } from "#/components/heroui/screen";
import { Text } from "#/components/heroui/text";
import { toast } from "#/components/heroui/toast";
import ReportFileSheet from "#/features/tabs/settings/screens/report/components/report-file-sheet";
import { client, openapi } from "#/lib/orpc";
import { authState } from "#/state/auth";

const MAX_BYTES = 30_000_000;
const KINDS = [
  { value: "picture", label: "Photo" },
  { value: "video", label: "Video" },
] as const;

type Files = Parameters<typeof ReportFileSheet>[0]["files"];

export default function LiveRequestScreen({
  route,
}: StaticScreenProps<{ id: string }>) {
  const { id } = route.params;
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const { user } = useSnapshot(authState);
  const guest = !user || user.isAnonymous === true;
  const key = ["live-request", id, user?.id ?? "guest"];
  const detail = useQuery({
    queryKey: key,
    queryFn: () => client.liveRequest.detail({ id }),
  });
  const submit = useMutation(openapi.liveRequest.submit.mutationOptions());
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("picture");
  const [files, setFiles] = useState<Files>([]);
  const [sheetOpen, setSheetOpen] = useState(false);

  function signedIn(): boolean {
    if (guest) {
      navigation.navigate("SignIn", { redirect: true });
    }
    return !guest;
  }

  async function confirm(reportId: string, answer: "seen" | "not-seen") {
    if (!signedIn()) {
      return;
    }
    try {
      await client.liveRequest.confirm({ reportId, answer });
      await queryClient.invalidateQueries({ queryKey: key });
    } catch {
      toast.error("Couldn't save your answer", {
        description: "Please try again.",
      });
    }
  }

  function send() {
    if (!signedIn()) {
      return;
    }
    const size = files.reduce((total, file) => {
      const bytes =
        "size" in file ? file.size : "fileSize" in file ? file.fileSize : 0;
      return total + (bytes ?? 0);
    }, 0);
    if (!(title.trim() && description.trim() && files.length)) {
      toast.error("Add a headline, what you saw and a photo or video");
      return;
    }
    if (size >= MAX_BYTES) {
      toast.error("Files must be under 30MB in total");
      return;
    }
    const form = new FormData();
    form.append("requestId", id);
    form.append("title", title.trim());
    form.append("description", description.trim());
    form.append("reportType", kind);
    for (const file of files) {
      form.append("files[]", new ExpoFile(file.uri));
    }
    submit.mutate(form, {
      onSuccess: () => {
        setTitle("");
        setDescription("");
        setFiles([]);
        toast("Thank you", {
          description: "Our editors will check what you sent.",
        });
      },
      onError: () =>
        toast.error("Could not send", {
          description: "Please check your connection and try again.",
        }),
    });
  }

  const request =
    detail.data && !/^\[SAMPLE\]\s*/i.test(detail.data.title)
      ? detail.data
      : undefined;
  return (
    <Screen className="bg-white" statusBarStyle="dark">
      <KeyboardAwareScrollView contentContainerClassName="gap-4 px-4 pt-3 pb-safe-4">
        {detail.isPending ? <ActivityIndicator /> : null}
        {detail.isError || (!detail.isPending && !request) ? (
          <Text>This request has closed or could not be loaded.</Text>
        ) : null}
        {request ? (
          <>
            <Text className="font-bold text-xl">{request.title}</Text>
            <Text className="text-muted">
              {request.area ? `${request.area}, ` : ""}
              {request.state}
            </Text>
            <Text>{request.instructions}</Text>
            <Text className="rounded-xl bg-surface p-3 font-semibold">
              Stay safe and do not confront anyone. Never photograph ballot
              papers or inside voting cubicles.
            </Text>

            {request.updates.map((update) => (
              <View
                className="gap-2 rounded-xl border border-separator p-4"
                key={update.id}
              >
                <Text className="font-bold">
                  {update.verified ? "Verified" : "Unverified: can you check?"}
                </Text>
                <Text>{update.summary}</Text>
                <Text className="text-muted text-sm">
                  {update.seen} saw this · {update.notSeen} did not
                </Text>
                {update.mine || update.verified ? null : (
                  <View className="flex-row gap-4">
                    {(
                      [
                        ["seen", "I see this too"],
                        ["not-seen", "Not what I see"],
                      ] as const
                    ).map(([answer, label]) => (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{
                          selected: update.myAnswer === answer,
                        }}
                        className={`min-h-11 justify-center rounded-full border px-4 ${update.myAnswer === answer ? "border-p-500 bg-p-500/10" : "border-separator"}`}
                        key={answer}
                        onPress={() => confirm(update.id, answer)}
                      >
                        <Text>{label}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            ))}

            <Text className="font-bold text-lg">Send what you saw</Text>
            <Text className="text-muted text-sm">
              Your name and files go to NewsSpend editors and are not shown to
              other readers.
            </Text>
            <TextInput
              accessibilityLabel="Headline"
              className="min-h-12 rounded-xl border border-separator px-3 text-foreground"
              maxLength={120}
              onChangeText={setTitle}
              placeholder="Headline"
              value={title}
            />
            <TextInput
              accessibilityLabel="What you saw"
              className="min-h-24 rounded-xl border border-separator p-3 text-foreground"
              maxLength={2000}
              multiline
              onChangeText={setDescription}
              placeholder="What did you see, where and when?"
              textAlignVertical="top"
              value={description}
            />
            <View className="flex-row gap-2">
              {KINDS.map((option) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: kind === option.value }}
                  className={`min-h-11 justify-center rounded-full border px-4 ${kind === option.value ? "border-p-500 bg-p-500/10" : "border-separator"}`}
                  key={option.value}
                  onPress={() => {
                    setKind(option.value);
                    setFiles([]);
                  }}
                >
                  <Text>{option.label}</Text>
                </Pressable>
              ))}
            </View>
            <ReportFileSheet
              files={files}
              open={sheetOpen}
              reportType={kind}
              setFiles={setFiles}
              setOpen={setSheetOpen}
            />
            <Button isDisabled={submit.isPending} onPress={send}>
              <Button.Label>
                {submit.isPending ? "Sending…" : "Send to editors"}
              </Button.Label>
            </Button>
          </>
        ) : null}
      </KeyboardAwareScrollView>
    </Screen>
  );
}
