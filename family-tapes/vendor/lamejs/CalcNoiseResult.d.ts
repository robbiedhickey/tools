export default class CalcNoiseResult {
    /**
     * sum of quantization noise > masking
     */
    /**
     * sum of all quantization noise
     */
    /**
     * max quantization noise
     */
    max_noise: number;
    /**
     * number of quantization noise > masking
     */
    over_count: number;
    /**
     * SSD-like cost of distorted bands
     */
    over_SSD: number;
    bits: number;
}
