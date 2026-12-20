/** Scalefactor band boundaries (long, short and the partitioned sfb21 / sfb12 bands). */
export default class ScaleFac {
    l: Int32Array<ArrayBuffer>;
    s: Int32Array<ArrayBuffer>;
    psfb21: Int32Array<ArrayBuffer>;
    psfb12: Int32Array<ArrayBuffer>;
    constructor(l?: readonly number[], s?: readonly number[], psfb21?: readonly number[], psfb12?: readonly number[]);
}
