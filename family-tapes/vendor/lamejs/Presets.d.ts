import type LameGlobalFlags from './LameGlobalFlags.js';
/** Index of the nearest entry in the full bitrate table (borrowed from DM abr presets). */
export declare function nearestBitrateFullIndex(bitrate: number): number;
/**
 * LAME's CBR setup applies the ABR preset for the bitrate. None of these options
 * are user settable here, so every value comes straight from the table.
 */
export declare function applyAbrPreset(gfp: LameGlobalFlags, kbps: number): void;
