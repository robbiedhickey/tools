import type LameGlobalFlags from './LameGlobalFlags.js';
import type Quantize from './Quantize.js';
import type III_psy_ratio from './III_psy_ratio.js';
/** CBR bit allocation and quantization for one frame. */
export default class CBRNewIterationLoop {
    private readonly quantize;
    private readonly l3_xmin;
    private readonly xrpow;
    private readonly targ_bits;
    constructor(quantize: Quantize);
    iteration_loop(gfp: LameGlobalFlags, pe: number[][], ratio: III_psy_ratio[][]): void;
}
