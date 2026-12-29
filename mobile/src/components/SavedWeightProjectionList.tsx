import { Text, View } from "react-native";
import { formatDateKeyLabel } from "../lib/appCalendar";
import {
  savedWeightProjectionMethodLabel,
  type SavedWeightProjection,
} from "../lib/weight/savedWeightProjections";
import { colors } from "../theme";
import { SwipeCommitDeleteRow } from "./SwipeCommitDeleteRow";
import { Card } from "./ui";

export function SavedWeightProjectionList({
  rows,
  timeZone,
  onDelete,
}: {
  rows: SavedWeightProjection[];
  timeZone?: string | null;
  onDelete: (id: string) => void;
}) {
  if (rows.length === 0) return null;

  return (
    <View style={{ marginTop: 16 }}>
      <Text style={{ fontSize: 20, fontWeight: "800", color: colors.text, marginBottom: 8 }}>
        Saved
      </Text>
      {rows.map((row) => {
        const method = savedWeightProjectionMethodLabel(row.method);
        const house = row.houseNumber != null ? ` · House ${row.houseNumber}` : "";
        return (
          <SwipeCommitDeleteRow
            key={row.id}
            onDelete={() => onDelete(row.id)}
            style={{ marginBottom: 10 }}
          >
            <Card style={{ marginBottom: 0, paddingVertical: 12, paddingHorizontal: 14 }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: colors.text }}>
                {row.weightLbs.toFixed(2)} lb
              </Text>
              <Text style={{ marginTop: 2, fontSize: 14, fontWeight: "700", color: colors.muted }}>
                {formatDateKeyLabel(row.savedOn, timeZone)}
                {` · ${method}`}
                {house}
              </Text>
            </Card>
          </SwipeCommitDeleteRow>
        );
      })}
    </View>
  );
}
