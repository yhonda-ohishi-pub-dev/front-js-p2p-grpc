// gRPC-Web frame codec
// Format: [1 byte flags][4 bytes length (big-endian)][N bytes data]

export interface Frame {
  flags: number;
  data: Uint8Array;
}

// Frame flags
export const DATA_FRAME = 0x00;
export const TRAILER_FRAME = 0x01;

export function encodeFrame(frame: Frame): Uint8Array {
  const result = new Uint8Array(5 + frame.data.length);
  result[0] = frame.flags;
  const view = new DataView(result.buffer);
  view.setUint32(1, frame.data.length, false); // big-endian
  result.set(frame.data, 5);
  return result;
}

export function createDataFrame(data: Uint8Array): Frame {
  return { flags: DATA_FRAME, data };
}

export function createTrailerFrame(trailers: Record<string, string>): Frame {
  const lines = Object.entries(trailers).map(([k, v]) => `${k}: ${v}`);
  const text = lines.join('\r\n');
  const data = new TextEncoder().encode(text);
  return { flags: TRAILER_FRAME, data };
}

export interface DecodeResult {
  frames: Frame[];
  remaining: Uint8Array;
}

export function decodeFrames(buffer: Uint8Array): DecodeResult {
  const frames: Frame[] = [];
  let offset = 0;

  while (offset + 5 <= buffer.length) {
    const flags = buffer[offset];
    const view = new DataView(buffer.buffer, buffer.byteOffset + offset + 1, 4);
    const length = view.getUint32(0, false); // big-endian

    if (offset + 5 + length > buffer.length) {
      // Incomplete frame
      break;
    }

    const data = buffer.slice(offset + 5, offset + 5 + length);
    frames.push({ flags, data });
    offset += 5 + length;
  }

  return {
    frames,
    remaining: buffer.slice(offset),
  };
}

export function parseTrailers(data: Uint8Array): Record<string, string> {
  const text = new TextDecoder().decode(data);
  const trailers: Record<string, string> = {};

  for (const line of text.split('\r\n')) {
    const colonIndex = line.indexOf(':');
    if (colonIndex > 0) {
      const key = line.slice(0, colonIndex).trim().toLowerCase();
      const value = line.slice(colonIndex + 1).trim();
      trailers[key] = value;
    }
  }

  return trailers;
}
