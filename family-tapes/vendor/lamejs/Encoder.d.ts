import type BitStream from './BitStream.js';
import type PsyModel from './PsyModel.js';
import type CBRNewIterationLoop from './CBRNewIterationLoop.js';
import type LameGlobalFlags from './LameGlobalFlags.js';
export default class Encoder {
    private readonly bs;
    private readonly psy;
    private readonly loop;
    /**
     * ENCDELAY The encoder delay.
     *
     * Minimum allowed is MDCTDELAY (see below)
     *
     * The first 96 samples will be attenuated, so using a value less than 96
     * will result in corrupt data for the first 96-ENCDELAY samples.
     *
     * suggested: 576 set to 1160 to sync with FhG.
     */
    static ENCDELAY: number;
    /**
     * make sure there is at least one complete frame after the last frame
     * containing real data
     *
     * Using a value of 288 would be sufficient for a a very sophisticated
     * decoder that can decode granule-by-granule instead of frame by frame. But
     * lets not assume this, and assume the decoder will not decode frame N
     * unless it also has data for frame N+1
     */
    static POSTDELAY: number;
    /**
     * delay of the MDCT used in mdct.c original ISO routines had a delay of
     * 528! Takehiro's routines:
     */
    static MDCTDELAY: number;
    static FFTOFFSET: number;
    /**
     * number of subbands
     */
    static SBLIMIT: number;
    /**
     * parition bands bands
     */
    static CBANDS: number;
    /**
     * number of critical bands/scale factor bands where masking is computed
     */
    static SBPSY_l: number;
    static SBPSY_s: number;
    /**
     * total number of scalefactor bands encoded
     */
    static SBMAX_l: number;
    static SBMAX_s: number;
    static PSFB21: number;
    static PSFB12: number;
    /**
     * FFT sizes
     */
    static BLKSIZE: number;
    static HBLKSIZE: number;
    static BLKSIZE_s: number;
    static HBLKSIZE_s: number;
    static NORM_TYPE: number;
    static START_TYPE: number;
    static SHORT_TYPE: number;
    static STOP_TYPE: number;
    static fircoef: number[];
    constructor(bs: BitStream, psy: PsyModel, loop: CBRNewIterationLoop);
    private newMDCT;
    /***********************************************************************
     *
     * encoder and decoder delays
     *
     ***********************************************************************/
    /**
     * <PRE>
     * layer III enc->dec delay:  1056 (1057?)   (observed)
     * layer  II enc->dec delay:   480  (481?)   (observed)
     *
     * polyphase 256-16             (dec or enc)        = 240
     * mdct      256+32  (9*32)     (dec or enc)        = 288
     * total:    512+16
     *
     * My guess is that delay of polyphase filterbank is actualy 240.5
     * (there are technical reasons for this, see postings in mp3encoder).
     * So total Encode+Decode delay = ENCDELAY + 528 + 1
     * </PRE>
     */
    /**
     * auto-adjust of ATH, useful for low volume Gabriel Bouvigne 3 feb 2001
     *
     * modifies some values in gfp.internal_flags.ATH (gfc.ATH)
     */
    private adjust_ATH;
    /**
     * <PRE>
     *  some simple statistics
     *
     *  bitrate index 0: free bitrate . not allowed in VBR mode
     *  : bitrates, kbps depending on MPEG version
     *  bitrate index 15: forbidden
     *
     *  mode_ext:
     *  0:  LR
     *  1:  LR-i
     *  2:  MS
     *  3:  MS-i
     * </PRE>
     */
    private lame_encode_frame_init;
    /**
     * <PRE>
     * encodeframe()           Layer 3
     *
     * encode a single frame
     *
     *
     *    lame_encode_frame()
     *
     *
     *                           gr 0            gr 1
     *    inbuf:           |--------------|--------------|--------------|
     *
     *
     *    Polyphase (18 windows, each shifted 32)
     *    gr 0:
     *    window1          <----512---.
     *    window18                 <----512---.
     *
     *    gr 1:
     *    window1                         <----512---.
     *    window18                                <----512---.
     *
     *
     *
     *    MDCT output:  |--------------|--------------|--------------|
     *
     *    FFT's                    <---------1024---------.
     *                                             <---------1024-------.
     *
     *
     *
     *        inbuf = buffer of PCM data size=MP3 framesize
     *        encoder acts on inbuf[ch][0], but output is delayed by MDCTDELAY
     *        so the MDCT coefficints are from inbuf[ch][-MDCTDELAY]
     *
     *        psy-model FFT has a 1 granule delay, so we feed it data for the
     *        next granule.
     *        FFT is centered over granule:  224+576+224
     *        So FFT starts at:   576-224-MDCTDELAY
     *
     *        MPEG2:  FFT ends at:  BLKSIZE+576-224-MDCTDELAY      (1328)
     *        MPEG1:  FFT ends at:  BLKSIZE+2*576-224-MDCTDELAY    (1904)
     *
     *        MPEG2:  polyphase first window:  [0..511]
     *                          18th window:   [544..1055]          (1056)
     *        MPEG1:            36th window:   [1120..1631]         (1632)
     *                data needed:  512+framesize-32
     *
     *        A close look newmdct.c shows that the polyphase filterbank
     *        only uses data from [0..510] for each window.  Perhaps because the window
     *        used by the filterbank is zero for the last point, so Takehiro's
     *        code doesn't bother to compute with it.
     *
     *        FFT starts at 576-224-MDCTDELAY (304)  = 576-FFTOFFSET
     *
     * </PRE>
     */
    private readonly masking;
    private readonly tot_ener;
    private readonly pe;
    private readonly blocktype;
    lame_encode_mp3_frame(gfp: LameGlobalFlags, inbuf_l: Float32Array, inbuf_r: Float32Array, mp3buf: Int8Array, mp3bufPos: number, mp3buf_size: number): number;
}
