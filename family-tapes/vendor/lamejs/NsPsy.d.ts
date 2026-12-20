/**
 * Variables used for --nspsytune
 *
 * @author Ken
 *
 */
export default class NsPsy {
    last_en_subshort: Float32Array[];
    lastAttacks: Int32Array;
    pefirbuf: Float32Array;
    /**
     * short block tuning
     */
    attackthre: number;
}
