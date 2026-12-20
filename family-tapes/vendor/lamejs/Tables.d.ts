export declare class HuffCodeTab {
    xlen: number;
    linmax: number;
    table: number[];
    hlen: number[];
    constructor(len: number, max: number, tab: number[] | null, hl: number[] | null);
}
export default class Tables {
    static t1HB: number[];
    static t2HB: number[];
    static t3HB: number[];
    static t5HB: number[];
    static t6HB: number[];
    static t7HB: number[];
    static t8HB: number[];
    static t9HB: number[];
    static t10HB: number[];
    static t11HB: number[];
    static t12HB: number[];
    static t13HB: number[];
    static t15HB: number[];
    static t16HB: number[];
    static t24HB: number[];
    static t32HB: number[];
    static t33HB: number[];
    static t1l: number[];
    static t2l: number[];
    static t3l: number[];
    static t5l: number[];
    static t6l: number[];
    static t7l: number[];
    static t8l: number[];
    static t9l: number[];
    static t10l: number[];
    static t11l: number[];
    static t12l: number[];
    static t13l: number[];
    static t15l: number[];
    static t16_5l: number[];
    static t16l: number[];
    static t24l: number[];
    static t32l: number[];
    static t33l: number[];
    static ht: HuffCodeTab[];
    /**
     * <CODE>
     *  for (i = 0; i < 16*16; i++) [
     *      largetbl[i] = ((ht[16].hlen[i]) << 16) + ht[24].hlen[i];
     *  ]
     * </CODE>
     *
     */
    static largetbl: number[];
    /**
     * <CODE>
     *  for (i = 0; i < 3*3; i++) [
     *      table23[i] = ((ht[2].hlen[i]) << 16) + ht[3].hlen[i];
     *  ]
     * </CODE>
     *
     */
    static table23: number[];
    /**
     * <CODE>
     *  for (i = 0; i < 4*4; i++) [
     *       table56[i] = ((ht[5].hlen[i]) << 16) + ht[6].hlen[i];
     *   ]
     * </CODE>
     *
     */
    static table56: number[];
    static bitrate_table: number[][];
    /**
     * This is the scfsi_band table from 2.4.2.7 of the IS.
     */
    static scfsi_band: number[];
}
