// @ts-nocheck
"use server";

import { revalidatePath } from "next/cache";
import { calendarDaysBetween } from "@/lib/app-calendar";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { matchPlacementFarmGroups } from "@/lib/placement-import/match";
import { extractPlacementRows } from "@/lib/placement-import/extract";
import { farmGroupKey } from "@/lib/placement-import/parse";
import { coercePlacementRows } from "@/lib/placement-import/rows";
import {
  defaultCatchDateKey,
  resolveCatchAfterPlacementChange,
} from "@/lib/placement-import/catchDate";
import { buildPlacementFarmPreview } from "@/lib/schedule-import-preview";
import type {
  PlacementFarmPreview,
  PlacementRow,
} from "@/lib/placement-import/types";
import { getScheduleImport } from "@/lib/schedule-imports";
import { dateKeyFromDb } from "@/lib/visits/schedule";
import { readFile, writeFile } from "fs/promises";
import path from "path";
import { SCHEDULE_IMPORTS_DIR } from "@/lib/schedule-imports";
import type { ImportEntityGraph } from "@/lib/offline/remapIds";

const DEFAULT_SQ_FT = 29700;

function noonFromDateKey(dateKey: string) {
  return new Date(`${dateKey}T12:00:00.000Z`);
}

export type PlacementPreviewResult =
  | {
      ok: true;
      importId: string;
      farms: PlacementFarmPreview[];
      totalRows: number;
    }
  | { ok: false; error: string };

export type PlacementSelection = {
  key: string;
  selected: boolean;
  /** When matched and names differ, update saved farm name to imported name. */
  renameToImportedName?: boolean;
};

export type PlacementApplyResult =
  | {
      ok: true;
      createdFarms: number;
      updatedNames: number;
      createdFlocks: number;
      createdHouses: number;
      warnings: string[];
      graph: ImportEntityGraph;
    }
  | { ok: false; error: string };

async function buildServerImportGraph(keysByFarmId: Map<string, string>): Promise<ImportEntityGraph> {
  const farmIds = [...keysByFarmId.keys()];
  if (farmIds.length === 0) return { farms: [] };
  const farms = await prisma.farm.findMany({
    where: { id: { in: farmIds } },
    select: {
      id: true,
      farmName: true,
      farmNumber: true,
      houses: {
        where: { deletedAt: null },
        select: { id: true, houseNumber: true },
        orderBy: { houseNumber: "asc" },
      },
      flocks: {
        where: { deletedAt: null, flockStatus: "ACTIVE" },
        select: {
          id: true,
          flockNumber: true,
          flockStatus: true,
          placementDate: true,
          houseFlocks: { select: { id: true, houseId: true } },
        },
      },
    },
  });
  return {
    farms: farms.map((farm) => ({
      key: keysByFarmId.get(farm.id) ?? "",
      farmId: farm.id,
      farmName: farm.farmName,
      farmNumber: farm.farmNumber,
      houses: farm.houses,
      flocks: farm.flocks.map((flock) => ({
        id: flock.id,
        flockNumber: flock.flockNumber,
        flockStatus: flock.flockStatus,
        placementDate: dateKeyFromDb(flock.placementDate),
        houseFlocks: flock.houseFlocks,
      })),
    })),
  };
}

function parsedPath(importId: string) {
  return path.join(SCHEDULE_IMPORTS_DIR, `${importId}.placement.json`);
}

async function loadParsedRows(importId: string): Promise<PlacementRow[] | null> {
  try {
    const raw = await readFile(parsedPath(importId), "utf8");
    const parsed = coercePlacementRows(JSON.parse(raw));
    return parsed.length ? parsed : null;
  } catch {
    return null;
  }
}

export async function previewPlacementImportAction(
  importId: string,
): Promise<PlacementPreviewResult> {
  const user = await requireUser();
  if (!user.id) return { ok: false, error: "Unauthorized" };

  const found = await getScheduleImport(importId);
  if (!found || found.meta.importType !== "placement") {
    return { ok: false, error: "Placement upload not found." };
  }

  let rows = await loadParsedRows(importId);
  if (!rows) {
    try {
      const bytes = await readFile(found.absolutePath);
      rows = await extractPlacementRows({
        bytes,
        fileName: found.meta.originalName,
        mimeType: found.meta.mimeType,
      });
    } catch {
      return {
        ok: false,
        error: "Could not read that placement file. Try again, or use a PDF or spreadsheet.",
      };
    }
    if (rows.length === 0) {
      return {
        ok: false,
        error:
          "Could not read any placement rows. Use a Weekly Chick Placement PDF or a spreadsheet with Date Placed, Farm Code, Farm Name, Flock Code, House No, and Number Sent.",
      };
    }
    try {
      await writeFile(parsedPath(importId), JSON.stringify(rows), "utf8");
    } catch {
      // Preview can still succeed if the cache write fails.
    }
  }

  const farms = await buildPlacementFarmPreview(user.id, rows);
  return { ok: true, importId, farms, totalRows: rows.length };
}

export async function applyPlacementImportAction(input: {
  importId: string;
  selections: PlacementSelection[];
  rows?: PlacementRow[];
}): Promise<PlacementApplyResult> {
  const user = await requireUser();
  if (!user.id) return { ok: false, error: "Unauthorized" };

  const fromClient = coercePlacementRows(input.rows);
  const rows = fromClient.length > 0 ? fromClient : await loadParsedRows(input.importId);
  if (!rows?.length) {
    return { ok: false, error: "Parsed placement data missing. Upload and preview again." };
  }

  const selectedKeys = new Set(
    input.selections.filter((s) => s.selected).map((s) => s.key),
  );
  if (selectedKeys.size === 0) {
    return { ok: false, error: "Select at least one farm to import." };
  }

  const existing = await prisma.farm.findMany({
    where: { userId: user.id, deletedAt: null },
    include: {
      houses: { where: { deletedAt: null }, select: { id: true, houseNumber: true } },
    },
  });

  let createdFarms = 0;
  let updatedNames = 0;
  let createdFlocks = 0;
  let createdHouses = 0;
  const warnings: string[] = [];
  const keysByFarmId = new Map<string, string>();

  const selectedRows = rows.filter((r) =>
    selectedKeys.has(farmGroupKey(r.farmCode, r.farmName)),
  );

  const byFarm = new Map<string, PlacementRow[]>();
  for (const row of selectedRows) {
    const key = farmGroupKey(row.farmCode, row.farmName);
    const list = byFarm.get(key) ?? [];
    list.push(row);
    byFarm.set(key, list);
  }

  const farmEntries = Array.from(byFarm.entries());
  const farmMatches = matchPlacementFarmGroups(
    farmEntries.map(([, farmRows]) => ({
      farmName: farmRows[0]!.farmName,
      farmCode: farmRows[0]!.farmCode,
    })),
    existing.map((f) => ({ id: f.id, farmName: f.farmName, farmNumber: f.farmNumber })),
  );

  for (let farmIndex = 0; farmIndex < farmEntries.length; farmIndex++) {
    const [key, farmRows] = farmEntries[farmIndex]!;
    const sample = farmRows[0]!;
    const match = farmMatches[farmIndex]!;

    let farmId: string;
    let houses = match.farm
      ? existing.find((f) => f.id === match.farm!.id)?.houses ?? []
      : [];

    if (match.farm) {
      farmId = match.farm.id;
      const data: { farmName?: string } = {};
      // Farm #, logs, and checklists stay. Only the farm name comes from the sheet.
      if (match.farm.farmName.trim() !== sample.farmName.trim()) {
        data.farmName = sample.farmName;
        updatedNames += 1;
      }
      if (Object.keys(data).length > 0) {
        await prisma.farm.update({ where: { id: farmId }, data });
      }
    } else {
      const maxHouse = Math.max(...farmRows.map((r) => r.houseNo), 1);
      const created = await prisma.farm.create({
        data: {
          userId: user.id,
          farmName: sample.farmName,
          growerName: "",
          farmNumber: null,
          numberOfHouses: maxHouse,
          houses: {
            create: Array.from({ length: maxHouse }, (_, i) => ({
              houseNumber: i + 1,
              squareFootage: DEFAULT_SQ_FT,
            })),
          },
        },
        include: { houses: { select: { id: true, houseNumber: true } } },
      });
      farmId = created.id;
      houses = created.houses;
      createdFarms += 1;
      createdHouses += created.houses.length;
      existing.push({
        ...created,
        houses: created.houses,
      } as (typeof existing)[number]);
    }
    keysByFarmId.set(farmId, key);

    // Ensure every referenced house exists (gap-tolerant).
    const needed = Array.from(new Set(farmRows.map((r) => r.houseNo)));
    for (const houseNo of needed) {
      if (houses.some((h) => h.houseNumber === houseNo)) continue;
      const created = await prisma.house.create({
        data: {
          farmId,
          houseNumber: houseNo,
          squareFootage: DEFAULT_SQ_FT,
        },
        select: { id: true, houseNumber: true },
      });
      houses.push(created);
      createdHouses += 1;
      await prisma.farm.update({
        where: { id: farmId },
        data: { numberOfHouses: Math.max(...houses.map((h) => h.houseNumber)) },
      });
    }

    const houseByNumber = new Map(houses.map((h) => [h.houseNumber, h.id]));

    // Last row for a house wins. Update that house in place so mortality,
    // catch, visits, and the generator log stay on this farm.
    const byHouse = new Map<number, PlacementRow>();
    for (const row of farmRows) byHouse.set(row.houseNo, row);
    const touchedFlockIds = new Set<string>();
    const placeChangedFlockIds = new Set<string>();

    for (const row of byHouse.values()) {
      const houseId = houseByNumber.get(row.houseNo);
      if (!houseId) continue;
      const placementDate = noonFromDateKey(row.datePlaced);
      const occupied = await prisma.houseFlock.findFirst({
        where: {
          houseId,
          flock: { farmId, flockStatus: "ACTIVE", deletedAt: null },
        },
        include: {
          flock: { select: { placementDate: true, projectedCatchDate: true } },
        },
      });
      if (occupied) {
        const previousPlacement =
          (occupied.placementDate && dateKeyFromDb(occupied.placementDate)) ||
          dateKeyFromDb(occupied.flock.placementDate);
        const previousCatch =
          (occupied.catchDate && dateKeyFromDb(occupied.catchDate)) ||
          (occupied.flock.projectedCatchDate &&
            dateKeyFromDb(occupied.flock.projectedCatchDate)) ||
          null;
        const nextCatchKey = resolveCatchAfterPlacementChange({
          previousPlacementDate: previousPlacement,
          nextPlacementDate: row.datePlaced,
          previousCatchDate: previousCatch,
        });
        await prisma.houseFlock.update({
          where: { id: occupied.id },
          data: {
            placedBirdCount: row.numberSent,
            placementDate,
            catchDate: noonFromDateKey(nextCatchKey),
          },
        });
        if (previousPlacement !== row.datePlaced) {
          placeChangedFlockIds.add(occupied.flockId);
        }
        touchedFlockIds.add(occupied.flockId);
        continue;
      }
      const activeCandidates = await prisma.flock.findMany({
        where: { farmId, flockStatus: "ACTIVE", deletedAt: null },
        include: { _count: { select: { houseFlocks: true } } },
        orderBy: { placementDate: "asc" },
      });
      let target = null as (typeof activeCandidates)[number] | null;
      let bestGap = Number.POSITIVE_INFINITY;
      for (const candidate of activeCandidates) {
        const placeKey = dateKeyFromDb(candidate.placementDate);
        const gap = placeKey ? Math.abs(calendarDaysBetween(placeKey, row.datePlaced)) : 0;
        if (candidate._count.houseFlocks === 0 || gap <= 14) {
          if (gap < bestGap) {
            target = candidate;
            bestGap = gap;
          }
        }
      }
      const priorTargetPlace = target ? dateKeyFromDb(target.placementDate) : null;
      const nextCatchKey = target
        ? resolveCatchAfterPlacementChange({
            previousPlacementDate: priorTargetPlace,
            nextPlacementDate: row.datePlaced,
            previousCatchDate: target.projectedCatchDate
              ? dateKeyFromDb(target.projectedCatchDate)
              : null,
          })
        : defaultCatchDateKey(row.datePlaced);
      if (!target) {
        target = await prisma.flock.create({
          data: {
            farmId,
            flockNumber: row.flockId,
            placementDate,
            projectedCatchDate: noonFromDateKey(nextCatchKey),
            initialBirdCount: row.numberSent,
            flockStatus: "ACTIVE",
          },
        });
        createdFlocks += 1;
      } else if (priorTargetPlace && priorTargetPlace !== row.datePlaced) {
        placeChangedFlockIds.add(target.id);
      }
      await prisma.houseFlock.create({
        data: {
          flockId: target.id,
          houseId,
          placedBirdCount: row.numberSent,
          placementDate,
          catchDate: noonFromDateKey(nextCatchKey),
        },
      });
      touchedFlockIds.add(target.id);
    }

    for (const flockId of touchedFlockIds) {
      const hfs = await prisma.houseFlock.findMany({
        where: { flockId },
        select: { placementDate: true, catchDate: true, placedBirdCount: true },
      });
      if (!hfs.length) continue;
      const dates = hfs
        .map((row) => row.placementDate?.getTime())
        .filter((value): value is number => value != null);
      const catchKeys = hfs
        .map((row) => (row.catchDate ? dateKeyFromDb(row.catchDate) : null))
        .filter((value): value is string => Boolean(value))
        .sort();
      const total = hfs.reduce((sum, row) => sum + (row.placedBirdCount ?? 0), 0);
      const placementKey = dates.length
        ? dateKeyFromDb(new Date(Math.min(...dates)))
        : null;
      const projectedCatchKey =
        catchKeys[0] ?? (placementKey ? defaultCatchDateKey(placementKey) : null);
      await prisma.flock.update({
        where: { id: flockId },
        data: {
          ...(placementKey ? { placementDate: noonFromDateKey(placementKey) } : {}),
          ...(projectedCatchKey
            ? { projectedCatchDate: noonFromDateKey(projectedCatchKey) }
            : {}),
          initialBirdCount: total,
        },
      });
    }

    if (placeChangedFlockIds.size > 0) {
      await prisma.followUpCompletion.deleteMany({
        where: { flockId: { in: [...placeChangedFlockIds] } },
      });
    }
  }

  revalidatePath("/");
  revalidatePath("/farms");
  return {
    ok: true,
    createdFarms,
    updatedNames,
    createdFlocks,
    createdHouses,
    warnings,
    graph: await buildServerImportGraph(keysByFarmId),
  };
}
