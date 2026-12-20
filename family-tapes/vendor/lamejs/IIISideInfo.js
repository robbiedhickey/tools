import GrInfo from './GrInfo.js';
export default class IIISideInfo {
    tt = [[null, null], [null, null]];
    main_data_begin = 0;
    private_bits = 0;
    resvDrain_pre = 0;
    resvDrain_post = 0;
    scfsi = [new Int32Array(4), new Int32Array(4)];
    constructor() {
        for (let gr = 0; gr < 2; gr++) {
            for (let ch = 0; ch < 2; ch++) {
                this.tt[gr][ch] = new GrInfo();
            }
        }
    }
}
