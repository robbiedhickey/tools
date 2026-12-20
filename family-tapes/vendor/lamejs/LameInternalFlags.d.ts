import IIISideInfo from './IIISideInfo.js';
import ScaleFac from './ScaleFac.js';
import NsPsy from './NsPsy.js';
import III_psy_xmin from './III_psy_xmin.js';
import ATH from './ATH.js';
/** Psycho-model tuning values (was a private class inside Lame.ts). */
export interface PSY {
    mask_adjust: number;
    mask_adjust_short: number;
    bo_l_weight: Float32Array;
    bo_s_weight: Float32Array;
}
/**
 * max size of header is 38
 */
export declare class Header {
    write_timing: number;
    ptr: number;
    buf: Int8Array;
}
export default class LameInternalFlags {
    static MFSIZE: number;
    static MAX_HEADER_BUF: number;
    static MAX_BITS_PER_CHANNEL: number;
    static MAX_BITS_PER_GRANULE: number;
    static BPC: number;
    lame_encode_frame_init: number;
    iteration_init_init: number;
    fill_buffer_resample_init: number;
    mfbuf: Float32Array[];
    /**
     * granules per frame
     */
    mode_gr: number;
    /**
     * number of channels in the input data stream (PCM or decoded PCM)
     */
    channels_in: number;
    /**
     * number of channels in the output data stream (not used for decoding)
     */
    channels_out: number;
    /**
     * input_samp_rate/output_samp_rate
     */
    resample_ratio: number;
    mf_samples_to_encode: number;
    mf_size: number;
    bitrate_index: number;
    samplerate_index: number;
    /**
     * normalized frequency bounds of passband
     */
    lowpass1: number;
    lowpass2: number;
    /**
     * 0 = none 1 = ISO AAC model 2 = allow scalefac_select=1
     */
    noise_shaping: number;
    l3_side: IIISideInfo;
    /**
     * padding for the current frame?
     */
    padding: number;
    frac_SpF: number;
    slot_lag: number;
    OldValue: Int32Array;
    CurrentStep: Int32Array;
    masking_lower: number;
    bv_scf: Int32Array;
    inbuf_old: Float32Array[];
    blackfilt: Float32Array[];
    itime: Float64Array;
    sideinfo_len: number;
    sb_sample: Float32Array[][][];
    amp_filter: Float32Array;
    /**
     * <PRE>
     * mpeg1: buffer=511 bytes  smallest frame: 96-38(sideinfo)=58
     * max number of frames in reservoir:  8
     * mpeg2: buffer=255 bytes.  smallest frame: 24-23bytes=1
     * with VBR, if you are encoding all silence, it is possible to
     * have 8kbs/24khz frames with 1byte of data each, which means we need
     * to buffer up to 255 headers!
     * </PRE>
     */
    /**
     * also, max_header_buf has to be a power of two
     */
    /**
     * max size of header is 38
     */
    header: Header[];
    h_ptr: number;
    w_ptr: number;
    /**
     * in bits
     */
    ResvSize: number;
    /**
     * in bits
     */
    ResvMax: number;
    scalefac_band: ScaleFac;
    nb_s1: Float32Array[];
    nb_s2: Float32Array[];
    s3_ss: Float32Array | null;
    s3_ll: Float32Array | null;
    decay: number;
    thm: III_psy_xmin[];
    en: III_psy_xmin[];
    /**
     * fft and energy calculation
     */
    tot_ener: Float32Array;
    /**
     * loudness^2 approx. per granule and channel
     */
    loudness_sq: Float32Array[];
    /**
     * account for granule delay of L3psycho_anal
     */
    loudness_sq_save: Float32Array;
    bo_l: Int32Array;
    bo_s: Int32Array;
    npart_l: number;
    npart_s: number;
    s3ind: Int32Array[];
    s3ind_s: Int32Array[];
    numlines_s: Int32Array;
    numlines_l: Int32Array;
    rnumlines_l: Float32Array;
    /**
     * block type
     */
    blocktype_old: Int32Array;
    /**
     * variables used for --nspsytune
     */
    nsPsy: NsPsy;
    /**
     * used for Xing VBR header
     */
    /**
     * all ATH related stuff
     */
    ATH: ATH | null;
    PSY: PSY | null;
    in_buffer_nsamples: number;
    in_buffer_0: Float32Array | null;
    in_buffer_1: Float32Array | null;
    constructor();
}
