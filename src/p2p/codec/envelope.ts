// gRPC-Web request/response envelope codec

import { DATA_FRAME, TRAILER_FRAME, encodeFrame, createDataFrame, decodeFrames, parseTrailers } from './frame';

export interface RequestEnvelope {
  path: string;
  headers: Record<string, string>;
  message: Uint8Array;
}

export interface ResponseEnvelope {
  headers: Record<string, string>;
  messages: Uint8Array[];
  trailers: Record<string, string>;
}

// gRPC status codes
export const StatusCode = {
  OK: 0,
  CANCELLED: 1,
  UNKNOWN: 2,
  INVALID_ARGUMENT: 3,
  DEADLINE_EXCEEDED: 4,
  NOT_FOUND: 5,
  ALREADY_EXISTS: 6,
  PERMISSION_DENIED: 7,
  RESOURCE_EXHAUSTED: 8,
  FAILED_PRECONDITION: 9,
  ABORTED: 10,
  OUT_OF_RANGE: 11,
  UNIMPLEMENTED: 12,
  INTERNAL: 13,
  UNAVAILABLE: 14,
  DATA_LOSS: 15,
  UNAUTHENTICATED: 16,
} as const;

export function encodeRequest(envelope: RequestEnvelope): Uint8Array {
  const pathBytes = new TextEncoder().encode(envelope.path);
  const headersJson = JSON.stringify(envelope.headers);
  const headersBytes = new TextEncoder().encode(headersJson);
  const dataFrame = encodeFrame(createDataFrame(envelope.message));

  // Format: [4 bytes path length][path][4 bytes headers length][headers][frames...]
  const totalLength = 4 + pathBytes.length + 4 + headersBytes.length + dataFrame.length;
  const result = new Uint8Array(totalLength);
  const view = new DataView(result.buffer);

  let offset = 0;

  // Path length + path
  view.setUint32(offset, pathBytes.length, false);
  offset += 4;
  result.set(pathBytes, offset);
  offset += pathBytes.length;

  // Headers length + headers
  view.setUint32(offset, headersBytes.length, false);
  offset += 4;
  result.set(headersBytes, offset);
  offset += headersBytes.length;

  // Data frame
  result.set(dataFrame, offset);

  return result;
}

export function decodeResponse(data: Uint8Array): ResponseEnvelope {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;

  // Headers length + headers
  const headersLength = view.getUint32(offset, false);
  offset += 4;
  const headersJson = new TextDecoder().decode(data.slice(offset, offset + headersLength));
  const headers = JSON.parse(headersJson) as Record<string, string>;
  offset += headersLength;

  // Decode frames
  const { frames } = decodeFrames(data.slice(offset));

  const messages: Uint8Array[] = [];
  let trailers: Record<string, string> = {};

  for (const frame of frames) {
    if (frame.flags === DATA_FRAME) {
      messages.push(frame.data);
    } else if (frame.flags === TRAILER_FRAME) {
      trailers = parseTrailers(frame.data);
    }
  }

  return { headers, messages, trailers };
}

export class GrpcError extends Error {
  code: number;
  trailers: Record<string, string>;

  constructor(code: number, message: string, trailers: Record<string, string> = {}) {
    super(message);
    this.name = 'GrpcError';
    this.code = code;
    this.trailers = trailers;
  }
}
