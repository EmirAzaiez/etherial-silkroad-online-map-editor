// Decoders for Tab_RefTactics + Tab_RefAISkill numeric fields.
// Values are best-guess mappings based on common vSRO server conventions —
// correct as needed once verified against the live server enum.

export type Decoded = { code: number; label: string };

const dict = (entries: Record<number, string>) => (code: number): Decoded => ({
    code,
    label: entries[code] ?? `Unknown (${code})`,
});

export const decodeAggressType = dict({
    0: 'Passive',
    1: 'Aggressive',
});

export const decodeChangeTarget = dict({
    0: 'Never switches',
    1: 'Closest target',
    2: 'Lowest HP',
    3: 'Highest threat',
    4: 'Last attacker',
});

export const decodeBattleStyle = dict({
    0: 'Melee',
    1: 'Bow / ranged',
    2: 'Magic',
    3: 'Mixed',
});

export const decodeKeepDistance = dict({
    0: 'No constraint',
    1: 'Close (melee)',
    2: 'Mid range',
    3: 'Long range',
});

export const decodeTraceType = dict({
    0: 'Always pursue',
    1: 'Limited pursuit',
    2: 'Boundary pursuit',
});

export const decodeTraceBoundary = dict({
    0: 'No boundary',
    1: 'Hive bound',
    2: 'Region bound',
    3: 'Spawn radius',
});

export const decodeHomingType = dict({
    0: 'Walk back',
    1: 'Teleport home',
    2: 'Run back',
});

export const decodeFleeType = dict({
    0: 'Never flees',
    1: 'Flees at low HP',
    2: 'Flees on stamina drop',
});

export const decodeHelp = dict({
    0: 'Ignores allies',
    1: 'Same race',
    2: 'Same hive',
    3: 'All allies',
});

export const decodeDiversionBasis = dict({
    0: 'None',
    1: 'Distance',
    2: 'HP ratio',
    3: 'Damage dealt',
    4: 'Healing done',
    5: 'Threat',
    6: 'Race',
    7: 'Class',
    8: 'Job',
});

export const decodeExecuteCondition = dict({
    0: 'Always',
    1: 'HP below %',
    2: 'HP above %',
    3: 'Target count ≥',
    4: 'Distance ≤',
    5: 'Periodic (sec)',
    6: 'Ally dead',
    7: 'Self buff missing',
    8: 'On hit',
});

export function decodeAdditionOptionFlag(flag: number): string[] {
    if (!flag) return [];
    const flags: { mask: number; label: string }[] = [
        { mask: 0x0001, label: 'No respawn on death' },
        { mask: 0x0002, label: 'Boss' },
        { mask: 0x0004, label: 'Event mob' },
        { mask: 0x0008, label: 'Champion' },
        { mask: 0x0010, label: 'Quest mob' },
        { mask: 0x0020, label: 'Cannot be tamed' },
        { mask: 0x0040, label: 'Immune to crit' },
        { mask: 0x0080, label: 'Cannot flee' },
        { mask: 0x0100, label: 'Phantom' },
        { mask: 0x0200, label: 'Trap' },
        { mask: 0x0400, label: 'Hidden HP bar' },
        { mask: 0x0800, label: 'Pierce immune' },
    ];
    return flags.filter((f) => (flag & f.mask) === f.mask).map((f) => f.label);
}

export type TacticsRow = {
    dwTacticsID: number;
    dwObjID: number;
    btAIQoS: number;
    nMaxStamina: number;
    btMaxStaminaVariance: number;
    nSightRange: number;
    btAggressType: number;
    AggressData: number;
    btChangeTarget: number;
    btHelpRequestTo: number;
    btHelpResponseTo: number;
    btBattleStyle: number;
    BattleStyleData: number;
    btDiversionBasis: number;
    DiversionBasisData1: number;
    DiversionBasisData2: number;
    DiversionBasisData3: number;
    DiversionBasisData4: number;
    DiversionBasisData5: number;
    DiversionBasisData6: number;
    DiversionBasisData7: number;
    DiversionBasisData8: number;
    btDiversionKeepBasis: number;
    DiversionKeepBasisData1: number;
    DiversionKeepBasisData2: number;
    DiversionKeepBasisData3: number;
    DiversionKeepBasisData4: number;
    DiversionKeepBasisData5: number;
    DiversionKeepBasisData6: number;
    DiversionKeepBasisData7: number;
    DiversionKeepBasisData8: number;
    btKeepDistance: number;
    KeepDistanceData: number;
    btTraceType: number;
    btTraceBoundary: number;
    TraceData: number;
    btHomingType: number;
    HomingData: number;
    btAggressTypeOnHoming: number;
    btFleeType: number;
    dwChampionTacticsID: number;
    AdditionOptionFlag: number;
    szDescString128: string;
};

export type AISkillRow = {
    TacticsID: number;
    SkillCodeName: string;
    ExcuteConditionType: number;
    ExcuteConditionData: number;
    Option: number;
};

/**
 * One-line plain-language summary of a tactics row.
 * Useful as a tooltip / spawn list subtitle.
 */
export function summarizeTactics(t: TacticsRow): string {
    const parts: string[] = [];
    parts.push(decodeAggressType(t.btAggressType).label);
    if (t.nSightRange) parts.push(`sight ${t.nSightRange}m`);
    if (t.AggressData && t.btAggressType) parts.push(`aggro range ${t.AggressData}`);
    parts.push(decodeBattleStyle(t.btBattleStyle).label);
    if (t.btTraceType) parts.push(`pursuit: ${decodeTraceType(t.btTraceType).label}`);
    if (t.btFleeType) parts.push(decodeFleeType(t.btFleeType).label);
    if (t.btHelpRequestTo) parts.push(`calls ${decodeHelp(t.btHelpRequestTo).label}`);
    return parts.join(' · ');
}

/**
 * Concentric range circles to draw around a selected nest, in world units.
 * Returns 0-radius entries when the underlying field is zero so the caller can skip.
 */
export function getTacticsRanges(t: TacticsRow): { id: string; label: string; radius: number; color: string }[] {
    return [
        { id: 'sight', label: 'Sight', radius: t.nSightRange || 0, color: '#4aa3ff' },
        { id: 'aggro', label: 'Aggro', radius: t.btAggressType ? t.AggressData || 0 : 0, color: '#ff5c5c' },
        { id: 'keep', label: 'Keep distance', radius: t.KeepDistanceData || 0, color: '#ffaa3c' },
        { id: 'trace', label: 'Pursuit', radius: t.TraceData || 0, color: '#a060ff' },
        { id: 'homing', label: 'Homing', radius: t.HomingData || 0, color: '#3cdbb1' },
    ].filter((r) => r.radius > 0);
}
