'use client';

// _RefClimate — the weather/climate catalog the region editor's climate picker
// offers.
// Read from /api/ref/refclimate like every other ref table. Without a backend
// the picker falls back to a plain numeric input.
import { createRefTableStore, useRefTableAutoLoad } from '@/features/database-refs/use-ref-table';

export type RefClimateRow = {
    ID: number;
    InitialWeather: number;
    InitialAmount: number;
    ChangeWeather: number;
    Division: number;
    Duration: number;
    DurationVariance: number;
    Snowfall: number;
    SnowfallVariance: number;
    ProbSnow: number;
    Rainfall: number;
    RainfallVariance: number;
    ProbRain: number;
    Service: number;
    CodeName128: string;
    ObjName128: string;
    ThemeCodeName128: string;
    SlotIndex: number;
    Story128: string;
    DDJFile128: string;
};

export const useRefClimateStore = createRefTableStore<RefClimateRow>('refclimate');

export function useRefClimateAutoLoad() {
    useRefTableAutoLoad(useRefClimateStore);
}
