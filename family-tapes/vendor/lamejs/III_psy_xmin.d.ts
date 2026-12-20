/** Energies or masking thresholds per scalefactor band (long, and short × 3 windows). */
export default class III_psy_xmin {
    l: Float32Array<ArrayBuffer>;
    s: Float32Array[];
    assign(other: III_psy_xmin): void;
}
