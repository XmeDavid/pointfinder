import type { Base, CheckInMethod } from "@/types";
import { resolveCheckInMethod } from "@/types/checkIn";
import apiClient from "./client";

/** Older backends omit the method; treat their rows as the NFC bases they are. */
function normalizeBase(base: Base): Base {
  return { ...base, checkInMethod: resolveCheckInMethod(base.checkInMethod), checkInRadiusM: base.checkInRadiusM ?? null };
}

export interface CreateBaseDto {
  name: string;
  description: string;
  lat: number;
  lng: number;
  fixedChallengeId?: string;
  hidden?: boolean;
  /**
   * Operator-only game-scoped tag IDs (Wave B unification).
   * Never exposed to players — see backend `PlayerBaseResponse` for
   * the player-safe DTO and `PlayerControllerTest` for the enforcing
   * assertion.
   */
  tagIds?: string[];
  /** Stage this base belongs to (v2 stages feature) */
  stageId?: string | null;
  /** Omit on create to inherit the game default; explicit on update. */
  checkInMethod?: CheckInMethod;
  /** null clears the override so the base inherits the game default. */
  checkInRadiusM?: number | null;
}

/**
 * An update replaces the base: a fixed challenge that is left out is cleared, not kept.
 * Every field is required here so that leaving one out does not compile.
 */
export type UpdateBaseDto = Required<Omit<CreateBaseDto, 'fixedChallengeId'>> & { fixedChallengeId: string | null };

/** The base as it stands, with only the given fields changed. */
export function baseUpdate(base: Base, changes: Partial<UpdateBaseDto>): UpdateBaseDto {
  return {
    name: base.name,
    description: base.description ?? '',
    lat: base.lat,
    lng: base.lng,
    hidden: base.hidden,
    tagIds: base.tagIds ?? [],
    stageId: base.stageId ?? null,
    fixedChallengeId: base.fixedChallengeId ?? null,
    checkInMethod: base.checkInMethod,
    checkInRadiusM: base.checkInRadiusM ?? null,
    ...changes,
  };
}

export const basesApi = {
  listByGame: async (gameId: string): Promise<Base[]> => {
    const { data } = await apiClient.get<Base[]>(`/games/${gameId}/bases`);
    return data.map(normalizeBase);
  },

  create: async (data: CreateBaseDto & { gameId: string }): Promise<Base> => {
    const { gameId, ...body } = data;
    const { data: result } = await apiClient.post<Base>(`/games/${gameId}/bases`, body);
    return normalizeBase(result);
  },

  update: async (id: string, data: UpdateBaseDto & { gameId: string }): Promise<Base> => {
    const { gameId, ...body } = data;
    const { data: result } = await apiClient.put<Base>(`/games/${gameId}/bases/${id}`, body);
    return normalizeBase(result);
  },

  delete: async (id: string, gameId: string): Promise<void> => {
    await apiClient.delete(`/games/${gameId}/bases/${id}`);
  },

  /** Audited: records that a physical tag now carries this base's URL. */
  markNfcLinked: async (id: string, gameId: string): Promise<Base> => {
    const { data } = await apiClient.patch<Base>(`/games/${gameId}/bases/${id}/nfc-link`);
    return normalizeBase(data);
  },
  reorder: async (gameId: string, ids: string[]): Promise<void> => {
    await apiClient.patch(`/games/${gameId}/bases/reorder`, { ids });
  },
};
