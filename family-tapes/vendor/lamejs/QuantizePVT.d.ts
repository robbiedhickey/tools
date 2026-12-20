import ScaleFac from './ScaleFac.js';
import LameInternalFlags from './LameInternalFlags.js';
import CalcNoiseData from './CalcNoiseData.js';
import CalcNoiseResult from './CalcNoiseResult.js';
import GrInfo from './GrInfo.js';
import LameGlobalFlags from './LameGlobalFlags.js';
import III_psy_ratio from './III_psy_ratio.js';
import Takehiro from './Takehiro.js';
import Reservoir from './Reservoir.js';
import PsyModel from './PsyModel.js';
export default class QuantizePVT {
    private readonly tak;
    private readonly rv;
    private readonly psy;
    static Q_MAX: number;
    static Q_MAX2: number;
    static LARGE_BITS: number;
    static IXMAX_VAL: number;
    private readonly ix01;
    constructor(tak: Takehiro, rv: Reservoir, psy: PsyModel);
    private POW20;
    IPOW20(x: number): number;
    /**
     * <CODE>
     * minimum possible number of
     * -cod_info.global_gain + ((scalefac[] + (cod_info.preflag ? pretab[sfb] : 0))
     * << (cod_info.scalefac_scale + 1)) + cod_info.subblock_gain[cod_info.window[sfb]] * 8;
     *
     * for long block, 0+((15+3)<<2) = 18*4 = 72
     * for short block, 0+(15<<2)+7*8 = 15*4+56 = 116
     * </CODE>
     */
    /**
     * The following table is used to implement the scalefactor partitioning for
     * MPEG2 as described in section 2.4.3.2 of the IS. The indexing corresponds
     * to the way the tables are presented in the IS:
     *
     * [table_number][row_in_table][column of nr_of_sfb]
     */
    nr_of_sfb_block: number[][][];
    /**
     * Table B.6: layer3 preemphasis
     */
    pretab: number[];
    /**
     * Here are MPEG1 Table B.8 and MPEG2 Table B.1 -- Layer III scalefactor
     * bands. <BR>
     * Index into this using a method such as:<BR>
     * idx = fr_ps.header.sampling_frequency + (fr_ps.header.version * 3)
     */
    sfBandIndex: ScaleFac[];
    private pow20;
    private ipow20;
    private pow43;
    adj43: Float32Array;
    /**
     * <PRE>
     * compute the ATH for each scalefactor band cd range: 0..96db
     *
     * Input: 3.3kHz signal 32767 amplitude (3.3kHz is where ATH is smallest =
     * -5db) longblocks: sfb=12 en0/bw=-11db max_en0 = 1.3db shortblocks: sfb=5
     * -9db 0db
     *
     * Input: 1 1 1 1 1 1 1 -1 -1 -1 -1 -1 -1 -1 (repeated) longblocks: amp=1
     * sfb=12 en0/bw=-103 db max_en0 = -92db amp=32767 sfb=12 -12 db -1.4db
     *
     * Input: 1 1 1 1 1 1 1 -1 -1 -1 -1 -1 -1 -1 (repeated) shortblocks: amp=1
     * sfb=5 en0/bw= -99 -86 amp=32767 sfb=5 -9 db 4db
     *
     *
     * MAX energy of largest wave at 3.3kHz = 1db AVE energy of largest wave at
     * 3.3kHz = -11db Let's take AVE: -11db = maximum signal in sfb=12. Dynamic
     * range of CD: 96db. Therefor energy of smallest audible wave in sfb=12 =
     * -11 - 96 = -107db = ATH at 3.3kHz.
     *
     * ATH formula for this wave: -5db. To adjust to LAME scaling, we need ATH =
     * ATH_formula - 103 (db) ATH = ATH * 2.5e-10 (ener)
     * </PRE>
     */
    private ATHmdct;
    private compute_ath;
    /**
     * initialization for iteration_loop
     */
    iteration_init(gfp: LameGlobalFlags): void;
    /**
     * allocate bits among 2 channels based on PE<BR>
     * mt 6/99<BR>
     * bugfixes rh 8/01: often allocated more than the allowed 4095 bits
     */
    on_pe(gfp: LameGlobalFlags, pe: Float32Array[] | Float64Array[] | number[][], targ_bits: Int32Array | number[], mean_bits: number, gr: number, cbr: number): number;
    /**
     *  Robert Hegemann 2001-04-27:
     *  this adjusts the ATH, keeping the original noise floor
     *  affects the higher frequencies more than the lower ones
     */
    athAdjust(a: number, x: number, athFloor: number): number;
    /**
     * Calculate the allowed distortion for each scalefactor band, as determined
     * by the psychoacoustic model. xmin(sb) = ratio(sb) * en(sb) / bw(sb)
     *
     * returns number of sfb's with energy > ATH
     */
    calc_xmin(gfc: LameInternalFlags, ratio: III_psy_ratio, cod_info: GrInfo, pxmin: Float32Array): number;
    /** Squared quantization error over 2*l lines starting at j. */
    private calc_noise_core;
    /**
     * <PRE>
     * -oo dB  =>  -1.00
     * - 6 dB  =>  -0.97
     * - 3 dB  =>  -0.80
     * - 2 dB  =>  -0.64
     * - 1 dB  =>  -0.38
     *   0 dB  =>   0.00
     * + 1 dB  =>  +0.49
     * + 2 dB  =>  +1.06
     * + 3 dB  =>  +1.68
     * + 6 dB  =>  +3.69
     * +10 dB  =>  +6.45
     * </PRE>
     */
    calc_noise(cod_info: GrInfo, l3_xmin: Float32Array, distort: Float32Array, res: CalcNoiseResult, prev_noise: CalcNoiseData | null): number;
}
