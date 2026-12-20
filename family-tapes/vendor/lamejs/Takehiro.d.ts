import GrInfo from './GrInfo.js';
import QuantizePVT from './QuantizePVT.js';
import LameInternalFlags from './LameInternalFlags.js';
import IIISideInfo from './IIISideInfo.js';
import CalcNoiseData from './CalcNoiseData.js';
export default class Takehiro {
    static slen1_tab: number[];
    static slen2_tab: number[];
    /** Set right after construction; QuantizePVT and Takehiro refer to each other. */
    qupvt: QuantizePVT;
    /**
     * nonlinear quantization of xr More accurate formula than the ISO formula.
     * Takes into account the fact that we are quantizing xr . ix, but we want
     * ix^4/3 to be as close as possible to x^4/3. (taking the nearest int would
     * mean ix is as close as possible to xr, which is different.)
     *
     * From Segher Boessenkool <segher@eastsite.nl> 11/1999
     *
     * 09/2000: ASM code removed in favor of IEEE754 hack by Takehiro Tominaga.
     * If you need the ASM code, check CVS circa Aug 2000.
     *
     * 01/2004: Optimizations by Gabriel Bouvigne
     */
    private quantize_lines_xrpow_01;
    /**
     * XRPOW_FTOI is a macro to convert floats to ints.<BR>
     * if XRPOW_FTOI(x) = nearest_int(x), then QUANTFAC(x)=adj43asm[x]<BR>
     * ROUNDFAC= -0.0946<BR>
     *
     * if XRPOW_FTOI(x) = floor(x), then QUANTFAC(x)=asj43[x]<BR>
     * ROUNDFAC=0.4054<BR>
     *
     * Note: using floor() or 0| is extremely slow. On machines where the
     * TAKEHIRO_IEEE754_HACK code above does not work, it is worthwile to write
     * some ASM for XRPOW_FTOI().
     */
    private quantize_lines_xrpow;
    /**
     * Quantization function This function will select which lines to quantize
     * and call the proper quantization function
     */
    private quantize_xrpow;
    /**
     * ix_max
     */
    private ix_max;
    private count_bit_ESC;
    private count_bit_noESC;
    private count_bit_noESC_from2;
    private count_bit_noESC_from3;
    /*************************************************************************/
    /*************************************************************************/
    /**
     * Choose the Huffman table that will encode ix[begin..end] with the fewest
     * bits.
     *
     * Note: This code contains knowledge about the sizes and characteristics of
     * the Huffman tables as defined in the IS (Table B.7), and will not work
     * with any arbitrary tables.
     */
    private choose_table;
    /**
     * count_bit
     */
    noquant_count_bits(gfc: LameInternalFlags, gi: GrInfo, prev_noise: CalcNoiseData | null): number;
    count_bits(gfc: LameInternalFlags, xr: Float32Array, gi: GrInfo, prev_noise: CalcNoiseData | null): number;
    /**
     * re-calculate the best scalefac_compress using scfsi the saved bits are
     * kept in the bit reservoir.
     */
    private recalc_divide_init;
    private recalc_divide_sub;
    best_huffman_divide(gfc: LameInternalFlags, gi: GrInfo): void;
    private scfsi_calc;
    /**
     * Find the optimal way to store the scalefactors. Only call this routine
     * after final scalefactors have been chosen and the channel/granule will
     * not be re-encoded.
     */
    best_scalefac_store(gfc: LameInternalFlags, gr: number, ch: number, l3_side: IIISideInfo): void;
    /**
     * Also calculates the number of bits necessary to code the scalefactors.
     */
    scale_bitcount(cod_info: GrInfo): boolean;
    /**
     * Also counts the number of bits to encode the scalefacs but for MPEG 2
     * Lower sampling frequencies (24, 22.05 and 16 kHz.)
     *
     * This is reverse-engineered from section 2.4.3.2 of the MPEG2 IS,
     * "Audio Decoding Layer III"
     */
    scale_bitcount_lsf(cod_info: GrInfo): boolean;
    huffman_init(gfc: LameInternalFlags): void;
}
