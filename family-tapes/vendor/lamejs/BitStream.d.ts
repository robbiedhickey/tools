import LameInternalFlags from './LameInternalFlags.js';
import LameGlobalFlags from './LameGlobalFlags.js';
export default class BitStream {
    static EQ(a: number, b: number): boolean;
    static NEQ(a: number, b: number): boolean;
    /**
     * Bit stream buffer.
     */
    private buf;
    /**
     * Bit counter of bit stream.
     */
    private totbit;
    /**
     * Pointer to top byte in buffer.
     */
    private bufByteIdx;
    /**
     * Pointer to top bit of top byte in buffer.
     */
    private bufBitIdx;
    /**
     * compute bitsperframe and mean_bits for a layer III frame
     */
    getframebits(gfp: LameGlobalFlags): number;
    private putheader_bits;
    /**
     * write j bits into the bit stream
     */
    private putbits2;
    /**
     * Some combinations of bitrate, Fs, and stereo make it impossible to stuff
     * out a frame using just main_data, due to the limited number of bits to
     * indicate main_data_length. In these situations, we put stuffing bits into
     * the ancillary data...
     */
    private drain_into_ancillary;
    private putzeros;
    /**
     * write N bits into the header
     */
    private writeheader;
    private encodeSideInfo2;
    private huffman_coder_count1;
    /**
     * Implements the pseudocode of page 98 of the IS
     */
    private Huffmancode;
    /**
     * Note the discussion of huffmancodebits() on pages 28 and 29 of the IS, as
     * well as the definitions of the side information on pages 26 and 27.
     */
    private ShortHuffmancodebits;
    private LongHuffmancodebits;
    private writeMainData;
    private compute_flushbits;
    flush_bitstream(gfp: LameGlobalFlags): void;
    /**
     * This is called after a frame of audio has been quantized and coded. It
     * will write the encoded audio to the bitstream. Note that from a layer3
     * encoder's perspective the bit stream is primarily a series of main_data()
     * blocks, with header and side information inserted at the proper locations
     * to maintain framing. (See Figure A.7 in the IS).
     */
    format_bitstream(gfp: LameGlobalFlags): number;
    /** Copies data out of the internal MP3 bit buffer; -1 if `size` is too small. */
    copy_buffer(buffer: Int8Array, bufferPos: number, size: number): number;
    init_bit_stream_w(gfc: LameInternalFlags): void;
}
