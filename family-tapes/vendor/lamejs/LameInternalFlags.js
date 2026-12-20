import { new_float_n, new_int_n } from './common.js';
import IIISideInfo from './IIISideInfo.js';
import ScaleFac from './ScaleFac.js';
import NsPsy from './NsPsy.js';
import III_psy_xmin from './III_psy_xmin.js';
import Encoder from './Encoder.js';
import ATH from './ATH.js';
const MAX_HEADER_LEN = 40;
/**
 * max size of header is 38
 */
export class Header {
    write_timing = 0;
    ptr = 0;
    buf = new Int8Array(MAX_HEADER_LEN);
}
export default class LameInternalFlags {
    static MFSIZE = (3 * 1152 + Encoder.ENCDELAY - Encoder.MDCTDELAY);
    static MAX_HEADER_BUF = 256;
    static MAX_BITS_PER_CHANNEL = 4095;
    static MAX_BITS_PER_GRANULE = 7680;
    static BPC = 320;
    lame_encode_frame_init = 0;
    iteration_init_init = 0;
    fill_buffer_resample_init = 0;
    mfbuf = new_float_n([2, LameInternalFlags.MFSIZE]);
    /**
     * granules per frame
     */
    mode_gr = 0;
    /**
     * number of channels in the input data stream (PCM or decoded PCM)
     */
    channels_in = 0;
    /**
     * number of channels in the output data stream (not used for decoding)
     */
    channels_out = 0;
    /**
     * input_samp_rate/output_samp_rate
     */
    resample_ratio = 0.;
    mf_samples_to_encode = 0;
    mf_size = 0;
    bitrate_index = 0;
    samplerate_index = 0;
    /* lowpass and highpass filter control */
    /**
     * normalized frequency bounds of passband
     */
    lowpass1 = 0.;
    lowpass2 = 0.;
    /**
     * 0 = none 1 = ISO AAC model 2 = allow scalefac_select=1
     */
    noise_shaping = 0;
    l3_side = new IIISideInfo();
    /* used for padding */
    /**
     * padding for the current frame?
     */
    padding = 0;
    frac_SpF = 0;
    slot_lag = 0;
    /* variables used by Quantize */
    OldValue = new Int32Array(2);
    CurrentStep = new Int32Array(2);
    masking_lower = 0.;
    bv_scf = new Int32Array(576);
    /* BPC = maximum number of filter convolution windows to precompute */
    inbuf_old = new Array(2);
    blackfilt = new Array(2 * LameInternalFlags.BPC + 1);
    itime = new Float64Array(2);
    sideinfo_len = 0;
    /* variables for newmdct.c */
    sb_sample = new_float_n([2, 2, 18, Encoder.SBLIMIT]);
    amp_filter = new Float32Array(32);
    /* variables for BitStream */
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
    header = new Array(LameInternalFlags.MAX_HEADER_BUF);
    h_ptr = 0;
    w_ptr = 0;
    /* variables for Reservoir */
    /**
     * in bits
     */
    ResvSize = 0;
    /**
     * in bits
     */
    ResvMax = 0;
    scalefac_band = new ScaleFac();
    nb_s1 = new_float_n([4, Encoder.CBANDS]);
    nb_s2 = new_float_n([4, Encoder.CBANDS]);
    s3_ss = null;
    s3_ll = null;
    decay = 0.;
    thm = new Array(4);
    en = new Array(4);
    /**
     * fft and energy calculation
     */
    tot_ener = new Float32Array(4);
    /* loudness calculation (for adaptive threshold of hearing) */
    /**
     * loudness^2 approx. per granule and channel
     */
    loudness_sq = new_float_n([2, 2]);
    /**
     * account for granule delay of L3psycho_anal
     */
    loudness_sq_save = new Float32Array(2);
    bo_l = new Int32Array(Encoder.SBMAX_l);
    bo_s = new Int32Array(Encoder.SBMAX_s);
    npart_l = 0;
    npart_s = 0;
    s3ind = new_int_n([Encoder.CBANDS, 2]);
    s3ind_s = new_int_n([Encoder.CBANDS, 2]);
    numlines_s = new Int32Array(Encoder.CBANDS);
    numlines_l = new Int32Array(Encoder.CBANDS);
    rnumlines_l = new Float32Array(Encoder.CBANDS);
    /**
     * block type
     */
    blocktype_old = new Int32Array(2);
    /**
     * variables used for --nspsytune
     */
    nsPsy = new NsPsy();
    /**
     * used for Xing VBR header
     */
    /**
     * all ATH related stuff
     */
    ATH = null;
    PSY = null;
    in_buffer_nsamples = 0;
    in_buffer_0 = null;
    in_buffer_1 = null;
    constructor() {
        for (let i = 0; i < this.en.length; i++) {
            this.en[i] = new III_psy_xmin();
        }
        for (let i = 0; i < this.thm.length; i++) {
            this.thm[i] = new III_psy_xmin();
        }
        for (let i = 0; i < this.header.length; i++) {
            this.header[i] = new Header();
        }
    }
}
