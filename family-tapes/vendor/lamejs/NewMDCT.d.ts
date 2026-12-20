import type LameInternalFlags from './LameInternalFlags.js';
export default class NewMDCT {
    private readonly enwindow;
    private readonly NS;
    private readonly NL;
    private readonly win;
    private readonly tantab_l;
    private readonly cx;
    private readonly ca;
    private readonly cs;
    /**
     * new IDCT routine written by Takehiro TOMINAGA
     *
     * PURPOSE: Overlapping window on PCM samples<BR>
     *
     * SEMANTICS:<BR>
     * 32 16-bit pcm samples are scaled to fractional 2's complement and
     * concatenated to the end of the window buffer #x#. The updated window
     * buffer #x# is then windowed by the analysis window #c# to produce the
     * windowed sample #z#
     */
    private readonly order;
    /**
     * returns sum_j=0^31 a[j]*cos(PI*j*(k+1/2)/32), 0<=k<32
     */
    private window_subband;
    /**
     * Function: Calculation of the MDCT In the case of long blocks (type 0,1,3)
     * there are 36 coefficents in the time domain and 18 in the frequency
     * domain.<BR>
     * In the case of short blocks (type 2) there are 3 transformations with
     * short length. This leads to 12 coefficents in the time and 6 in the
     * frequency domain. In this case the results are stored side by side in the
     * vector out[].
     *
     * New layer3
     */
    private mdct_short;
    private mdct_long;
    mdct_sub48(gfc: LameInternalFlags, w0: ArrayLike<number>, w1: ArrayLike<number>): void;
}
