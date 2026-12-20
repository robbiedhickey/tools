import MPEGMode from './MPEGMode.js';
import { ShortBlock } from './common.js';
import type LameInternalFlags from './LameInternalFlags.js';
/** The settings LAME derives for one CBR stream (lame_global_flags). */
export default class LameGlobalFlags {
    in_samplerate: number;
    out_samplerate: number;
    /** sample scaling from the ABR preset table */
    scale: number;
    mode: MPEGMode;
    /** bitrate in kbps */
    brate: number;
    lowpassfreq: number;
    maskingadjust: number;
    maskingadjust_short: number;
    ATHcurve: number;
    ATHlower: number;
    short_blocks: ShortBlock;
    interChRatio: number;
    /** MPEG version: 1 = MPEG-1, 0 = MPEG-2 or MPEG-2.5 */
    version: number;
    /** samples per frame: 1152 (MPEG-1) or 576 */
    framesize: number;
    frameNum: number;
    internal_flags: LameInternalFlags | null;
}
