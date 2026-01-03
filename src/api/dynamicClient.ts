// Dynamic gRPC client for calling methods discovered via reflection
// Uses raw JSON input/output without proto schemas

import type { Transport } from '../hooks/useP2PConnection';

export interface DynamicUnaryResponse {
  message: Record<string, unknown>;
  headers: Record<string, string>;
  trailers: Record<string, string>;
}

export interface DynamicStreamingResponse {
  headers: Record<string, string>;
  trailers: Record<string, string>;
  messages: AsyncIterable<Record<string, unknown>>;
}

/**
 * Encode a JSON object to protobuf wire format (simplified)
 * This is a basic encoder that handles common proto3 field types
 */
function encodeJsonToProto(json: Record<string, unknown>): Uint8Array {
  // For empty objects, return empty buffer
  if (Object.keys(json).length === 0) {
    return new Uint8Array(0);
  }

  const parts: Uint8Array[] = [];
  let fieldNumber = 1;

  for (const [, value] of Object.entries(json)) {
    if (value === undefined || value === null) {
      fieldNumber++;
      continue;
    }

    const fieldParts = encodeField(fieldNumber, value);
    if (fieldParts) {
      parts.push(fieldParts);
    }
    fieldNumber++;
  }

  // Combine all parts
  const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }

  return result;
}

function encodeField(fieldNumber: number, value: unknown): Uint8Array | null {
  if (typeof value === 'string') {
    // Wire type 2 (length-delimited)
    const encoded = new TextEncoder().encode(value);
    const tag = (fieldNumber << 3) | 2;
    return encodeWithLength(tag, encoded);
  } else if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      // Wire type 0 (varint)
      const tag = (fieldNumber << 3) | 0;
      return encodeVarint(tag, value);
    } else {
      // Wire type 1 (64-bit) for doubles - simplified
      return null;
    }
  } else if (typeof value === 'boolean') {
    // Wire type 0 (varint)
    const tag = (fieldNumber << 3) | 0;
    return encodeVarint(tag, value ? 1 : 0);
  } else if (typeof value === 'bigint') {
    // Wire type 0 (varint)
    const tag = (fieldNumber << 3) | 0;
    return encodeVarintBigInt(tag, value);
  } else if (Array.isArray(value)) {
    // Repeated field - encode each element with same field number
    const parts: Uint8Array[] = [];
    for (const item of value) {
      const encoded = encodeField(fieldNumber, item);
      if (encoded) parts.push(encoded);
    }
    if (parts.length === 0) return null;
    const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  } else if (value instanceof Uint8Array) {
    // Wire type 2 (length-delimited) for bytes
    const tag = (fieldNumber << 3) | 2;
    return encodeWithLength(tag, value);
  } else if (typeof value === 'object') {
    // Nested message - wire type 2
    const nested = encodeJsonToProto(value as Record<string, unknown>);
    const tag = (fieldNumber << 3) | 2;
    return encodeWithLength(tag, nested);
  }

  return null;
}

function encodeWithLength(tag: number, data: Uint8Array): Uint8Array {
  const tagBytes = encodeVarintNumber(tag);
  const lengthBytes = encodeVarintNumber(data.length);
  const result = new Uint8Array(tagBytes.length + lengthBytes.length + data.length);
  result.set(tagBytes, 0);
  result.set(lengthBytes, tagBytes.length);
  result.set(data, tagBytes.length + lengthBytes.length);
  return result;
}

function encodeVarint(tag: number, value: number): Uint8Array {
  const tagBytes = encodeVarintNumber(tag);
  const valueBytes = encodeVarintNumber(value);
  const result = new Uint8Array(tagBytes.length + valueBytes.length);
  result.set(tagBytes, 0);
  result.set(valueBytes, tagBytes.length);
  return result;
}

function encodeVarintBigInt(tag: number, value: bigint): Uint8Array {
  const tagBytes = encodeVarintNumber(tag);
  const valueBytes = encodeVarintBigIntValue(value);
  const result = new Uint8Array(tagBytes.length + valueBytes.length);
  result.set(tagBytes, 0);
  result.set(valueBytes, tagBytes.length);
  return result;
}

function encodeVarintNumber(value: number): Uint8Array {
  const bytes: number[] = [];
  let v = value >>> 0; // Convert to unsigned
  while (v > 0x7f) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return new Uint8Array(bytes);
}

function encodeVarintBigIntValue(value: bigint): Uint8Array {
  const bytes: number[] = [];
  let v = value < 0n ? value + (1n << 64n) : value; // Handle negative as unsigned
  while (v > 0x7fn) {
    bytes.push(Number(v & 0x7fn) | 0x80);
    v >>= 7n;
  }
  bytes.push(Number(v));
  return new Uint8Array(bytes);
}

/**
 * Decode protobuf wire format to JSON (simplified)
 * This is a basic decoder that handles common proto3 field types
 */
function decodeProtoToJson(data: Uint8Array): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  let offset = 0;

  while (offset < data.length) {
    const [tag, newOffset] = readVarint(data, offset);
    offset = newOffset;

    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x7;

    let value: unknown;
    const fieldKey = `field${fieldNumber}`;

    switch (wireType) {
      case 0: { // Varint
        const [v, o] = readVarint(data, offset);
        offset = o;
        value = v;
        break;
      }
      case 1: { // 64-bit (fixed64, sfixed64, double)
        // Read 8 bytes as bigint
        const view = new DataView(data.buffer, data.byteOffset + offset, 8);
        value = view.getBigUint64(0, true);
        offset += 8;
        break;
      }
      case 2: { // Length-delimited
        const [length, o] = readVarint(data, offset);
        offset = o;
        const bytes = data.slice(offset, offset + length);
        offset += length;

        // Try to decode as string first, then as nested message
        try {
          const str = new TextDecoder().decode(bytes);
          // Check if it looks like valid UTF-8 text (no control chars except newline)
          if (/^[\x20-\x7E\n\r\t]*$/.test(str) || str.length === 0) {
            value = str;
          } else {
            // Might be bytes or nested message
            try {
              value = decodeProtoToJson(bytes);
            } catch {
              value = Array.from(bytes);
            }
          }
        } catch {
          // Binary data
          value = Array.from(bytes);
        }
        break;
      }
      case 5: { // 32-bit (fixed32, sfixed32, float)
        const view = new DataView(data.buffer, data.byteOffset + offset, 4);
        value = view.getUint32(0, true);
        offset += 4;
        break;
      }
      default:
        // Unknown wire type, skip
        console.warn(`Unknown wire type ${wireType} for field ${fieldNumber}`);
        continue;
    }

    // Handle repeated fields
    if (fieldKey in result) {
      const existing = result[fieldKey];
      if (Array.isArray(existing)) {
        existing.push(value);
      } else {
        result[fieldKey] = [existing, value];
      }
    } else {
      result[fieldKey] = value;
    }
  }

  return result;
}

function readVarint(data: Uint8Array, offset: number): [number, number] {
  let result = 0;
  let shift = 0;
  let b: number;

  do {
    b = data[offset++];
    result |= (b & 0x7f) << shift;
    shift += 7;
  } while (b >= 0x80 && offset < data.length);

  return [result >>> 0, offset];
}

export interface DynamicGrpcClient {
  /**
   * Call a unary method with JSON input/output
   */
  unary(
    methodPath: string,
    request: Record<string, unknown>
  ): Promise<DynamicUnaryResponse>;

  /**
   * Call a server streaming method with JSON input/output
   */
  serverStreaming(
    methodPath: string,
    request: Record<string, unknown>
  ): DynamicStreamingResponse;
}

/**
 * Create a dynamic gRPC client that works with JSON input/output
 */
export function createDynamicClient(transport: Transport): DynamicGrpcClient {
  return {
    async unary(
      methodPath: string,
      request: Record<string, unknown>
    ): Promise<DynamicUnaryResponse> {
      console.log('[DynamicClient] unary call:', methodPath, request);

      const requestBytes = encodeJsonToProto(request);
      console.log('[DynamicClient] encoded request:', Array.from(requestBytes).map(b => b.toString(16).padStart(2, '0')).join(' '));

      const response = await transport.unary(
        methodPath,
        request,
        () => requestBytes,
        (data: Uint8Array) => {
          console.log('[DynamicClient] response data length:', data.length);
          console.log('[DynamicClient] response hex:', Array.from(data.slice(0, 100)).map(b => b.toString(16).padStart(2, '0')).join(' '));
          return decodeProtoToJson(data);
        }
      );

      return {
        message: response.message as Record<string, unknown>,
        headers: response.headers,
        trailers: response.trailers,
      };
    },

    serverStreaming(
      methodPath: string,
      request: Record<string, unknown>
    ): DynamicStreamingResponse {
      console.log('[DynamicClient] streaming call:', methodPath, request);

      const requestBytes = encodeJsonToProto(request);
      console.log('[DynamicClient] encoded request:', Array.from(requestBytes).map(b => b.toString(16).padStart(2, '0')).join(' '));

      const response = transport.serverStreaming(
        methodPath,
        request,
        () => requestBytes,
        (data: Uint8Array) => {
          console.log('[DynamicClient] chunk data length:', data.length);
          return decodeProtoToJson(data);
        }
      );

      return {
        headers: response.headers,
        trailers: response.trailers,
        messages: response.messages as AsyncIterable<Record<string, unknown>>,
      };
    },
  };
}
