/** Nested Float32Arrays: `new_float_n([2, 576])` is `Float32Array[2][576]`; the caller names the type. */
export declare function new_float_n<T = Float32Array[]>(dims: number[]): T;
/** Nested Int32Arrays, like new_float_n. */
export declare function new_int_n<T = Int32Array[]>(dims: number[]): T;
/** LAME's short block policy. */
export declare const ShortBlock: {
    /** LAME may use them, even different block types for L/R. */
    readonly short_block_allowed: 0;
    /** LAME may use them, but always same block types in L/R. */
    readonly short_block_coupled: 1;
};
export type ShortBlock = typeof ShortBlock[keyof typeof ShortBlock];
