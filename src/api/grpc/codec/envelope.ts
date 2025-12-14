/**
 * gRPC-Web Envelope Codec
 */

import {
  encodeFrame,
  decodeFrames,
  createDataFrame,
  parseTrailers,
  FRAME_DATA,
  FRAME_TRAILER,
} from './frame';

// Request envelope sent from client to server
export interface RequestEnvelope {
  path: string;
  headers: Record<string, string>;
  message: Uint8Array;
}

// Response envelope received from server
export interface ResponseEnvelope {
  headers: Record<string, string>;
  messages: Uint8Array[];
  trailers: Record<string, string>;
}

// Standard gRPC status codes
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

/**
 * Encode a request envelope for sending over DataChannel
 */
export function encodeRequest(envelope: RequestEnvelope): Uint8Array {
  const encoder = new TextEncoder();

  const pathBytes = encoder.encode(envelope.path);
  const pathLength = pathBytes.length;

  const headersJson = JSON.stringify(envelope.headers);
  const headersBytes = encoder.encode(headersJson);
  const headersLength = headersBytes.length;

  const dataFrame = createDataFrame(envelope.message);
  const frameBytes = encodeFrame(dataFrame);

  const totalLength = 4 + pathLength + 4 + headersLength + frameBytes.length;
  const buffer = new Uint8Array(totalLength);
  const view = new DataView(buffer.buffer);

  let offset = 0;

  view.setUint32(offset, pathLength, false);
  offset += 4;

  buffer.set(pathBytes, offset);
  offset += pathLength;

  view.setUint32(offset, headersLength, false);
  offset += 4;

  buffer.set(headersBytes, offset);
  offset += headersLength;

  buffer.set(frameBytes, offset);

  return buffer;
}

/**
 * Decode a response envelope received from DataChannel
 */
export function decodeResponse(data: Uint8Array): ResponseEnvelope {
  const decoder = new TextDecoder('utf-8');
  const view = new DataView(data.buffer, data.byteOffset);

  let offset = 0;

  if (offset + 4 > data.length) {
    throw new Error('Incomplete response: missing headers length');
  }
  const headersLength = view.getUint32(offset, false);
  offset += 4;

  if (offset + headersLength > data.length) {
    throw new Error('Incomplete response: missing headers');
  }
  const headersBytes = data.slice(offset, offset + headersLength);
  const headersJson = decoder.decode(headersBytes);
  const headers = JSON.parse(headersJson) as Record<string, string>;
  offset += headersLength;

  const framesData = data.slice(offset);
  const { frames, remaining } = decodeFrames(framesData);

  if (remaining.length > 0) {
    throw new Error('Incomplete response: partial frame remaining');
  }

  const messages: Uint8Array[] = [];
  let trailers: Record<string, string> = {};

  for (const frame of frames) {
    if (frame.flags === FRAME_DATA) {
      messages.push(frame.data);
    } else if (frame.flags === FRAME_TRAILER) {
      trailers = parseTrailers(frame.data);
    } else {
      throw new Error(`Unknown frame flags: ${frame.flags}`);
    }
  }

  return { headers, messages, trailers };
}

/**
 * Check if a response is an error
 */
export function isErrorResponse(envelope: ResponseEnvelope): boolean {
  const status = envelope.trailers['grpc-status'];
  if (!status) {
    return false;
  }
  return parseInt(status, 10) !== StatusCode.OK;
}

/**
 * Get error details from a response envelope
 */
export function getError(envelope: ResponseEnvelope): { code: number; message: string } | null {
  if (!isErrorResponse(envelope)) {
    return null;
  }

  const code = parseInt(envelope.trailers['grpc-status'] || '2', 10);
  const message = envelope.trailers['grpc-message'] || 'Unknown error';

  return { code, message };
}

// Stream message flags for streaming RPC over DataChannel
export const StreamFlag = {
  DATA: 0x00,
  END: 0x01,
} as const;

// Stream message structure
export interface StreamMessage {
  requestId: string;
  flag: number;
  data: Uint8Array;
}

/**
 * Decode a stream message received from DataChannel
 * Format: [requestId_len(4)][requestId(N)][flag(1)][data...]
 *
 * Note: Server may send requestId as JSON headers object like {"x-request-id":"..."}
 * We need to extract the actual request ID from this.
 */
export function decodeStreamMessage(data: Uint8Array): StreamMessage {
  const view = new DataView(data.buffer, data.byteOffset);
  const decoder = new TextDecoder('utf-8');

  let offset = 0;

  if (offset + 4 > data.length) {
    throw new Error('Stream message too short');
  }
  const requestIdLen = view.getUint32(offset, false);
  offset += 4;

  if (offset + requestIdLen + 1 > data.length) {
    throw new Error('Incomplete stream message');
  }
  let requestId = decoder.decode(data.slice(offset, offset + requestIdLen));
  offset += requestIdLen;

  // Server may send headers JSON instead of plain requestId
  // e.g., {"x-request-id":"req-123"} instead of "req-123"
  if (requestId.startsWith('{')) {
    try {
      const headers = JSON.parse(requestId) as Record<string, string>;
      if (headers['x-request-id']) {
        requestId = headers['x-request-id'];
      }
    } catch {
      // Not valid JSON, use as-is
    }
  }

  const flag = data[offset];
  offset++;

  const msgData = data.slice(offset);

  return { requestId, flag, data: msgData };
}

/**
 * Check if data is a stream message
 *
 * Stream message format: [requestId_len(4)][requestId(N)][flag(1)][data...]
 * We check:
 * 1. requestIdLen is reasonable (between 1 and 255)
 * 2. requestId starts with "req-" or is JSON with "x-request-id"
 * 3. flag is DATA (0) or END (1)
 */
export function isStreamMessage(data: Uint8Array): boolean {
  if (data.length < 5) {
    return false;
  }

  const view = new DataView(data.buffer, data.byteOffset);
  const requestIdLen = view.getUint32(0, false);

  // requestIdLen should be reasonable
  if (requestIdLen === 0 || requestIdLen > 255) {
    return false;
  }

  if (4 + requestIdLen + 1 > data.length) {
    return false;
  }

  // Check if requestId looks like a valid request ID
  const decoder = new TextDecoder('utf-8');
  try {
    const requestIdBytes = data.slice(4, 4 + requestIdLen);
    const requestId = decoder.decode(requestIdBytes);

    // Valid requestId should start with "req-" or be JSON with "x-request-id"
    const isValidRequestId =
      requestId.startsWith('req-') ||
      (requestId.startsWith('{') && requestId.includes('x-request-id'));

    if (!isValidRequestId) {
      return false;
    }
  } catch {
    return false;
  }

  const flag = data[4 + requestIdLen];
  return flag === StreamFlag.DATA || flag === StreamFlag.END;
}
