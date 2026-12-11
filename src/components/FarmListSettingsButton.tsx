"use client";

import { useState, type FormEvent } from "react";
import {
  SettingsChipInput,
  SettingsFieldRow,
  SettingsValueChip,
  handleSettingsLayoutEnter,
} from "@/components/SettingsLayout";
import { Button, Label, Textarea } from "@/components/ui";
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

/** Gear on the farms list — edits farm info without leaving the list. */
export function FarmListSettingsButton({ farm }: { farm: FarmInfo }) {
  const { enabled, queue, snapshot } = useReplicaWrite();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setError(null);
  }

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
    close();
  }

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        aria-label={`Edit ${farm.farmName} settings`}
        title="Settings"
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200 hover:text-stone-900"
      >
        <GearIcon className="h-5 w-5" />
      </button>

      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`edit-farm-${farm.id}-title`}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-stone-200 bg-white p-5 pb-8 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id={`edit-farm-${farm.id}-title`}
              className="text-lg font-bold text-stone-900"
            >
              Edit Farm Info
            </h3>
            <form
              className="mt-4 space-y-1"
              onKeyDown={handleSettingsLayoutEnter}
              onSubmit={onSave}
            >
              <SettingsFieldRow label="Farm name" htmlFor={`list-farmName-${farm.id}`}>
                <SettingsValueChip className="min-w-[9.5rem] max-w-[14rem] flex-1">
                  <SettingsChipInput
                    id={`list-farmName-${farm.id}`}
                    name="farmName"
                    required
                    defaultValue={farm.farmName}
                    autoCapitalize="words"
                  />
                </SettingsValueChip>
              </SettingsFieldRow>
              <SettingsFieldRow label="Farm #" htmlFor={`list-farmNumber-${farm.id}`}>
                <SettingsValueChip className="min-w-[6rem] max-w-[9rem]">
                  <SettingsChipInput
                    id={`list-farmNumber-${farm.id}`}
                    name="farmNumber"
                    defaultValue={farm.farmNumber ?? ""}
                    autoCapitalize="characters"
                  />
                </SettingsValueChip>
              </SettingsFieldRow>
              <SettingsFieldRow label="Grower name" htmlFor={`list-growerName-${farm.id}`}>
                <SettingsValueChip className="min-w-[9.5rem] max-w-[14rem] flex-1">
                  <SettingsChipInput
                    id={`list-growerName-${farm.id}`}
                    name="growerName"
                    defaultValue={farm.growerName}
                    autoComplete="name"
                    autoCapitalize="words"
                  />
                </SettingsValueChip>
              </SettingsFieldRow>
              <div className="pt-2">
                <Label htmlFor={`list-notes-${farm.id}`}>Notes</Label>
                <Textarea
                  id={`list-notes-${farm.id}`}
                  name="notes"
                  rows={3}
                  defaultValue={farm.notes ?? ""}
                  className="scroll-mb-32"
                  onFocus={(e) =>
                    e.currentTarget.scrollIntoView({ block: "center", behavior: "smooth" })
                  }
                />
              </div>
              {error ? <p className="pt-2 text-sm font-semibold text-red-700">{error}</p> : null}
              <div className="flex flex-wrap gap-2 pt-3">
                <Button type="submit">Save</Button>
                <Button type="button" variant="ghost" onClick={close}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
