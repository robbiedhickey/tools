import III_psy_ratio from './III_psy_ratio.js';
import type LameGlobalFlags from './LameGlobalFlags.js';
export default class PsyModel {
    private fft;
    /** Work buffers for L3psycho_anal_ns, reused across granules; every slot read is written first. */
    private readonly scratch;
    private static readonly LOG10;
    private static readonly rpelev_s;
    private static readonly rpelev2_s;
    private static readonly DELBARK;
    private static readonly VO_SCALE;
    private static readonly temporalmask_sustain_sec;
    private static readonly NS_PREECHO_ATT0;
    private static readonly NSFIRLEN;
    private static readonly LN_TO_LOG10;
    /**
     * <PRE>
     *       L3psycho_anal.  Compute psycho acoustics.
     *
     *       Data returned to the calling program must be delayed by one
     *       granule.
     *
     *       This is done in two places.
     *       If we do not need to know the blocktype, the copying
     *       can be done here at the top of the program: we copy the data for
     *       the last granule (computed during the last call) before it is
     *       overwritten with the new data.  It looks like this:
     *
     *       0. static psymodel_data
     *       1. calling_program_data = psymodel_data
     *       2. compute psymodel_data
     *
     *       For data which needs to know the blocktype, the copying must be
     *       done at the end of this loop, and the old values must be saved:
     *
     *       0. static psymodel_data_old
     *       1. compute psymodel_data
     *       2. compute possible block type of this granule
     *       3. compute final block type of previous granule based on #2.
     *       4. calling_program_data = psymodel_data_old
     *       5. psymodel_data_old = psymodel_data
     *     psycho_loudness_approx
     *       jd - 2001 mar 12
     *    in:  energy   - BLKSIZE/2 elements of frequency magnitudes ^ 2
     *         gfp      - uses out_samplerate, ATHtype (also needed for ATHformula)
     *    returns: loudness^2 approximation, a positive value roughly tuned for a value
     *             of 1.0 for signals near clipping.
     *    notes:   When calibrated, feeding this function binary white noise at sample
     *             values +32767 or -32768 should return values that approach 3.
     *             ATHformula is used to approximate an equal loudness curve.
     *    future:  Data indicates that the shape of the equal loudness curve varies
     *             with intensity.  This function might be improved by using an equal
     *             loudness curve shaped for typical playback levels (instead of the
     *             ATH, that is shaped for the threshold).  A flexible realization might
     *             simply bend the existing ATH curve to achieve the desired shape.
     *             However, the potential gain may not be enough to justify an effort.
     * </PRE>
     */
    private psycho_loudness_approx;
    private compute_ffts;
    /**
     * <PRE>
     *  For example, with i = 10*log10(m2/m1)/10*16         (= log10(m2/m1)*16)
     *
     * abs(i)>8 is equivalent (as i is an integer) to
     * abs(i)>=9
     * i>=9 || i<=-9
     * equivalent to (as i is the biggest integer smaller than log10(m2/m1)*16
     * or the smallest integer bigger than log10(m2/m1)*16 depending on the sign of log10(m2/m1)*16)
     * log10(m2/m1)>=9/16 || log10(m2/m1)<=-9/16
     * exp10 is strictly increasing thus this is equivalent to
     * m2/m1 >= 10^(9/16) || m2/m1<=10^(-9/16) which are comparisons to constants
     * </PRE>
     */
    /**
     * as in if(i>8)
     */
    private static readonly I1LIMIT;
    /**
     * as in if(i>24) . changed 23
     */
    private static readonly I2LIMIT;
    /**
     * as in if(m<15)
     */
    private static readonly MLIMIT;
    private ma_max_i1;
    private ma_max_i2;
    private ma_max_m;
    /**
     * This is the masking table:<BR>
     * According to tonality, values are going from 0dB (TMN) to 9.3dB (NMT).<BR>
     * After additive masking computation, 8dB are added, so final values are
     * going from 8dB to 17.3dB
     *
     * pow(10, -0.0..-0.6)
     */
    private static readonly tab;
    private init_mask_add_max_values;
    private static readonly table1;
    private static readonly table2;
    private static readonly table3;
    /**
     * addition of simultaneous masking Naoki Shibata 2000/7
     */
    private mask_add;
    /**
     * addition of simultaneous masking Naoki Shibata 2000/7
     */
    /**
     * compute interchannel masking effects
     */
    private calc_interchannel_masking;
    /**
     * compute M/S thresholds from Johnston & Ferreira 1992 ICASSP paper
     */
    /**
     * Adjust M/S maskings if user set "msfix"
     *
     * Naoki Shibata 2000
     */
    /**
     * short block threshold calculation (part 2)
     *
     * partition band bo_s[sfb] is at the transition from scalefactor band sfb
     * to the next one sfb+1; enn and thmm have to be split between them
     */
    private convert_partition2scalefac_s;
    /**
     * longblock threshold calculation (part 2)
     */
    private convert_partition2scalefac_l;
    private compute_masking_s;
    private block_type_set;
    /**
     * these values are tuned only for 44.1kHz...
     */
    private static readonly regcoef_s;
    private pecalc_s;
    /**
     * these values are tuned only for 44.1kHz...
     */
    private static readonly regcoef_l;
    private pecalc_l;
    private calc_energy;
    private calc_mask_index_l;
    private static readonly fircoef;
    L3psycho_anal_ns(gfp: LameGlobalFlags, buffer: ArrayLike<number>[], bufPos: number, gr_out: number, masking_ratio: III_psy_ratio[][], percep_entropy: number[], energy: Float32Array, blocktype_d: Int32Array): void;
    /**
     * Apply HPF of fs/4 to the input signal. This is used for attack detection
     * / handling.
     */
    /**
     * compute M/S thresholds from Johnston & Ferreira 1992 ICASSP paper
     */
    /**
     *   The spreading function.  Values returned in units of energy
     */
    private s3_func;
    /**
     * see for example "Zwicker: Psychoakustik, 1982; ISBN 3-540-11401-7
     */
    private freq2bark;
    private init_numline;
    private init_s3_values;
    /**
     * NOTE: the bitrate reduction from the inter-channel masking effect is low
     * compared to the chance of getting annyoing artefacts. L3psycho_anal_vbr
     * does not use this feature. (Robert 071216)
     */
    psymodel_init(gfp: LameGlobalFlags): number;
    /**
     * Those ATH formulas are returning their minimum value for input = -1
     */
    private ATHformula_GB;
    ATHformula(f: number, gfp: LameGlobalFlags): number;
}
