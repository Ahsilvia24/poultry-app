"use client";

import { useState, type FormEvent } from "react";
import {
  SettingsChipInput,
  SettingsFieldRow,
  SettingsValueChip,
  handleSettingsLayoutEnter,
} from "@/components/SettingsLayout";
import { Button, Card, Label, Textarea } from "@/components/ui";
import { formDataToParts, formWrite } from "@/lib/offline/formPairs";
import { useReplicaWrite } from "@/lib/offline/useReplicaWrite";

type FarmInfo = {
  id: string;
  farmName: string;
  farmNumber?: string | null;
  growerName: string;
  notes: string | null;
  numberOfGenerators?: number | null;
};

function GearIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

const LOADING_ERROR = "Farms on this phone are still loading. Try Save again.";
const FARM_NUMBER_TAKEN = "That Farm # is already used on another farm.";

export function FarmInfoEditor({
  farm,
  actions,
}: {
  farm: FarmInfo;
  /** @deprecated Grower is edited in the settings form; not shown in the header. */
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  const { enabled, queue, snapshot } = useReplicaWrite();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!enabled) {
      setError(LOADING_ERROR);
      return;
    }
    const formData = new FormData(event.currentTarget);
    const farmNumber = String(formData.get("farmNumber") ?? "").trim();
    if (farmNumber && snapshot) {
      const taken = snapshot.farms.some(
        (row) =>
          row.id !== farm.id &&
          !row.deletedAt &&
          (row.farmNumber ?? "").trim().toUpperCase() === farmNumber.toUpperCase(),
      );
      if (taken) {
        setError(FARM_NUMBER_TAKEN);
        return;
      }
    }
    queue(
      formWrite("updateFarm", {
        farmId: farm.id,
        ...formDataToParts(formData),
      }),
    );
    setOpen(false);
  }

  return (
    <div className="contents">
      <div className="flex min-w-0 w-full items-center justify-end gap-2 overflow-hidden">
        <h1 className="min-w-0 flex-1 truncate text-right text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">
          {farm.farmName}
        </h1>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? "Close farm settings" : "Edit farm info"}
          aria-expanded={open}
          title="Edit Farm Info"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200 hover:text-stone-900"
        >
          <GearIcon className="h-5 w-5" />
        </button>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>

      {open ? (
        <Card className="col-span-2 text-left">
          <h2 className="font-bold text-stone-900">Edit Farm Info</h2>
          <form
            onSubmit={onSave}
            className="mt-4 space-y-1"
            onKeyDown={handleSettingsLayoutEnter}
          >
            <SettingsFieldRow label="Farm name" htmlFor="farmName">
              <SettingsValueChip className="min-w-[9.5rem] max-w-[14rem] flex-1">
                <SettingsChipInput
                  id="farmName"
                  name="farmName"
                  required
                  defaultValue={farm.farmName}
                  autoCapitalize="words"
                />
              </SettingsValueChip>
            </SettingsFieldRow>
            <SettingsFieldRow label="Farm #" htmlFor="farmNumber">
              <SettingsValueChip className="min-w-[6rem] max-w-[9rem]">
                <SettingsChipInput
                  id="farmNumber"
                  name="farmNumber"
                  defaultValue={farm.farmNumber ?? ""}
                  autoCapitalize="characters"
                />
              </SettingsValueChip>
            </SettingsFieldRow>
            <SettingsFieldRow label="Grower name" htmlFor="growerName">
              <SettingsValueChip className="min-w-[9.5rem] max-w-[14rem] flex-1">
                <SettingsChipInput
                  id="growerName"
                  name="growerName"
                  defaultValue={farm.growerName}
                  autoComplete="name"
                  autoCapitalize="words"
                />
              </SettingsValueChip>
            </SettingsFieldRow>
            <div className="pt-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                name="notes"
                rows={3}
                defaultValue={farm.notes ?? ""}
                className="scroll-mb-32"
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })}
              />
            </div>
            {error ? <p className="pt-2 text-sm font-semibold text-red-700">{error}</p> : null}
            <div className="flex flex-wrap gap-2 pt-3">
              <Button type="submit">Save</Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
