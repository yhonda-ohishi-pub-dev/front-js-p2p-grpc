/**
 * gRPC-Web Transport for HTTP/HTTPS endpoints
 *
 * Provides a transport layer that uses fetch() to communicate
 * with gRPC-Web servers over HTTP/HTTPS.
 */

import {
  createDataFrame,
  encodeFrame,
  decodeFrames,
  parseTrailers,
  FRAME_DATA,
  FRAME_TRAILER,
} from './codec/frame';
import type { CallOptions, UnaryResponse, StreamingResponse } from './streaming-transport';
import { GrpcError, StatusCode } from './streaming-transport';

export interface GrpcWebTransportOptions {
  /** Use JSON format instead of protobuf (application/grpc-web+json) */
  useJson?: boolean;
}

/**
 * gRPC-Web Transport that communicates over HTTP/HTTPS using fetch
 */
export class GrpcWebTransport {
  private baseUrl: string;
  private closed = false;
  private useJson: boolean;

  constructor(baseUrl: string, options?: GrpcWebTransportOptions) {
    // Remove trailing slash if present
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.useJson = options?.useJson ?? false;
  }

  /**
   * Perform a unary RPC call over HTTP
   */
  async unary<Req, Resp>(
    path: string,
    request: Req,
    serialize: (msg: Req) => Uint8Array,
    deserialize: (data: Uint8Array) => Resp,
    options?: CallOptions
  ): Promise<UnaryResponse<Resp>> {
    if (this.closed) {
      throw new Error('Transport is closed');
    }

    // Use JSON mode if enabled
    if (this.useJson) {
      return this.unaryJson(path, request, options);
    }

    const messageBytes = serialize(request);

    // Create gRPC-Web frame
    const frame = createDataFrame(messageBytes);
    const frameBytes = encodeFrame(frame);
    // Convert Uint8Array to ArrayBuffer for fetch compatibility
    const bodyBuffer = frameBytes.buffer.slice(
      frameBytes.byteOffset,
      frameBytes.byteOffset + frameBytes.byteLength
    ) as ArrayBuffer;

    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/grpc-web+proto',
      'Accept': 'application/grpc-web+proto',
      'X-Grpc-Web': '1',
      ...(options?.headers || {}),
    };

    const controller = new AbortController();
    const timeoutMs = options?.timeout || 30000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: bodyBuffer,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new GrpcError(
          StatusCode.UNAVAILABLE,
          `HTTP error: ${response.status} ${response.statusText}`,
          {}
        );
      }

      // Parse response headers
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key.toLowerCase()] = value;
      });

      // Read response body
      const responseData = new Uint8Array(await response.arrayBuffer());

      // Decode gRPC-Web frames
      const { frames, remaining } = decodeFrames(responseData);

      if (remaining.length > 0) {
        console.warn('[GrpcWebTransport] Partial frame remaining:', remaining.length);
      }

      const messages: Uint8Array[] = [];
      let trailers: Record<string, string> = {};

      for (const f of frames) {
        if (f.flags === FRAME_DATA) {
          messages.push(f.data);
        } else if (f.flags === FRAME_TRAILER) {
          trailers = parseTrailers(f.data);
        }
      }

      // Check for gRPC error in trailers
      const status = trailers['grpc-status'];
      if (status && parseInt(status, 10) !== StatusCode.OK) {
        const code = parseInt(status, 10);
        const message = trailers['grpc-message'] || 'Unknown error';
        throw new GrpcError(code, decodeURIComponent(message), trailers);
      }

      if (messages.length === 0) {
        throw new Error('No response message received');
      }

      const responseMessage = deserialize(messages[0]);

      return {
        message: responseMessage,
        headers: responseHeaders,
        trailers,
      };
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof GrpcError) {
        throw error;
      }
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new GrpcError(StatusCode.DEADLINE_EXCEEDED, `Request timeout after ${timeoutMs}ms`, {});
        }
        throw new GrpcError(StatusCode.UNAVAILABLE, error.message, {});
      }
      throw error;
    }
  }

  /**
   * Perform a unary RPC call using JSON format (application/grpc-web+json)
   */
  private async unaryJson<Req, Resp>(
    path: string,
    request: Req,
    options?: CallOptions
  ): Promise<UnaryResponse<Resp>> {
    const jsonBody = JSON.stringify(request);
    const jsonBytes = new TextEncoder().encode(jsonBody);

    // Create gRPC-Web frame with JSON payload
    const frame = createDataFrame(jsonBytes);
    const frameBytes = encodeFrame(frame);
    const bodyBuffer = frameBytes.buffer.slice(
      frameBytes.byteOffset,
      frameBytes.byteOffset + frameBytes.byteLength
    ) as ArrayBuffer;

    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/grpc-web+json',
      'Accept': 'application/grpc-web+json',
      'X-Grpc-Web': '1',
      ...(options?.headers || {}),
    };

    const controller = new AbortController();
    const timeoutMs = options?.timeout || 30000;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: bodyBuffer,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new GrpcError(
          StatusCode.UNAVAILABLE,
          `HTTP error: ${response.status} ${response.statusText}`,
          {}
        );
      }

      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key.toLowerCase()] = value;
      });

      const responseData = new Uint8Array(await response.arrayBuffer());
      const { frames, remaining } = decodeFrames(responseData);

      if (remaining.length > 0) {
        console.warn('[GrpcWebTransport] Partial frame remaining:', remaining.length);
      }

      const messages: string[] = [];
      let trailers: Record<string, string> = {};

      for (const f of frames) {
        if (f.flags === FRAME_DATA) {
          messages.push(new TextDecoder().decode(f.data));
        } else if (f.flags === FRAME_TRAILER) {
          trailers = parseTrailers(f.data);
        }
      }

      // Check for gRPC error in trailers
      const status = trailers['grpc-status'];
      if (status && parseInt(status, 10) !== StatusCode.OK) {
        const code = parseInt(status, 10);
        const message = trailers['grpc-message'] || 'Unknown error';
        throw new GrpcError(code, decodeURIComponent(message), trailers);
      }

      if (messages.length === 0) {
        throw new Error('No response message received');
      }

      const responseMessage = JSON.parse(messages[0]) as Resp;

      return {
        message: responseMessage,
        headers: responseHeaders,
        trailers,
      };
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof GrpcError) {
        throw error;
      }
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new GrpcError(StatusCode.DEADLINE_EXCEEDED, `Request timeout after ${timeoutMs}ms`, {});
        }
        throw new GrpcError(StatusCode.UNAVAILABLE, error.message, {});
      }
      throw error;
    }
  }

  /**
   * Perform a server streaming RPC call over HTTP
   * Note: This is a simplified implementation that reads all messages at once
   * For true streaming, you would need to use fetch with streaming body support
   */
  serverStreaming<Req, Resp>(
    path: string,
    request: Req,
    serialize: (msg: Req) => Uint8Array,
    deserialize: (data: Uint8Array) => Resp,
    options?: CallOptions
  ): StreamingResponse<Resp> {
    if (this.closed) {
      throw new Error('Transport is closed');
    }

    let trailers: Record<string, string> = {};

    // Use JSON mode if enabled
    const asyncIterator = this.useJson
      ? this.createStreamingIteratorJson<Req, Resp>(path, request, options, (t) => { trailers = t; })
      : this.createStreamingIterator(path, request, serialize, deserialize, options, (t) => { trailers = t; });

    return {
      headers: {},
      get trailers() {
        return trailers;
      },
      messages: {
        [Symbol.asyncIterator]: () => asyncIterator,
      },
    };
  }

  private async *createStreamingIterator<Req, Resp>(
    path: string,
    request: Req,
    serialize: (msg: Req) => Uint8Array,
    deserialize: (data: Uint8Array) => Resp,
    options: CallOptions | undefined,
    onTrailers: (trailers: Record<string, string>) => void
  ): AsyncGenerator<Resp, void, unknown> {
    const messageBytes = serialize(request);
    const frame = createDataFrame(messageBytes);
    const frameBytes = encodeFrame(frame);
    // Convert Uint8Array to ArrayBuffer for fetch compatibility
    const bodyBuffer = frameBytes.buffer.slice(
      frameBytes.byteOffset,
      frameBytes.byteOffset + frameBytes.byteLength
    ) as ArrayBuffer;

    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/grpc-web+proto',
      'Accept': 'application/grpc-web+proto',
      'X-Grpc-Web': '1',
      ...(options?.headers || {}),
    };

    const controller = new AbortController();
    const timeoutMs = options?.timeout || 300000; // 5 minutes for streaming
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: bodyBuffer,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new GrpcError(
          StatusCode.UNAVAILABLE,
          `HTTP error: ${response.status} ${response.statusText}`,
          {}
        );
      }

      // For streaming responses, we need to read the body incrementally
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Response body is not readable');
      }

      let buffer = new Uint8Array(0);

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          // Process any remaining data in buffer
          if (buffer.length > 0) {
            const { frames } = decodeFrames(buffer);
            for (const f of frames) {
              if (f.flags === FRAME_DATA) {
                yield deserialize(f.data);
              } else if (f.flags === FRAME_TRAILER) {
                onTrailers(parseTrailers(f.data));
              }
            }
          }
          break;
        }

        // Append new data to buffer
        const newBuffer = new Uint8Array(buffer.length + value.length);
        newBuffer.set(buffer);
        newBuffer.set(value, buffer.length);
        buffer = newBuffer;

        // Try to decode complete frames
        const decodeResult = decodeFrames(buffer);
        buffer = new Uint8Array(decodeResult.remaining);

        for (const f of decodeResult.frames) {
          if (f.flags === FRAME_DATA) {
            yield deserialize(f.data);
          } else if (f.flags === FRAME_TRAILER) {
            const trailers = parseTrailers(f.data);
            onTrailers(trailers);

            // Check for gRPC error
            const status = trailers['grpc-status'];
            if (status && parseInt(status, 10) !== StatusCode.OK) {
              const code = parseInt(status, 10);
              const message = trailers['grpc-message'] || 'Unknown error';
              throw new GrpcError(code, decodeURIComponent(message), trailers);
            }
          }
        }
      }
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof GrpcError) {
        throw error;
      }
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new GrpcError(StatusCode.DEADLINE_EXCEEDED, `Request timeout after ${timeoutMs}ms`, {});
        }
        throw new GrpcError(StatusCode.UNAVAILABLE, error.message, {});
      }
      throw error;
    }
  }

  /**
   * Create streaming iterator for JSON mode
   */
  private async *createStreamingIteratorJson<Req, Resp>(
    path: string,
    request: Req,
    options: CallOptions | undefined,
    onTrailers: (trailers: Record<string, string>) => void
  ): AsyncGenerator<Resp, void, unknown> {
    const jsonBody = JSON.stringify(request);
    const jsonBytes = new TextEncoder().encode(jsonBody);
    const frame = createDataFrame(jsonBytes);
    const frameBytes = encodeFrame(frame);
    const bodyBuffer = frameBytes.buffer.slice(
      frameBytes.byteOffset,
      frameBytes.byteOffset + frameBytes.byteLength
    ) as ArrayBuffer;

    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/grpc-web+json',
      'Accept': 'application/grpc-web+json',
      'X-Grpc-Web': '1',
      ...(options?.headers || {}),
    };

    const controller = new AbortController();
    const timeoutMs = options?.timeout || 300000; // 5 minutes for streaming
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    console.log('[GrpcWebTransport] streamingJson: fetching', url);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: bodyBuffer,
        signal: controller.signal,
      });

      console.log('[GrpcWebTransport] streamingJson: response status', response.status);
      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new GrpcError(
          StatusCode.UNAVAILABLE,
          `HTTP error: ${response.status} ${response.statusText}`,
          {}
        );
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Response body is not readable');
      }

      let buffer = new Uint8Array(0);
      let readCount = 0;

      while (true) {
        const { done, value } = await reader.read();
        readCount++;
        console.log('[GrpcWebTransport] streamingJson: read #' + readCount, 'done:', done, 'value length:', value?.length);

        if (done) {
          console.log('[GrpcWebTransport] streamingJson: stream done, remaining buffer:', buffer.length);
          if (buffer.length > 0) {
            const { frames } = decodeFrames(buffer);
            console.log('[GrpcWebTransport] streamingJson: final frames:', frames.length);
            for (const f of frames) {
              if (f.flags === FRAME_DATA) {
                const jsonStr = new TextDecoder().decode(f.data);
                console.log('[GrpcWebTransport] streamingJson: yielding final data');
                yield JSON.parse(jsonStr) as Resp;
              } else if (f.flags === FRAME_TRAILER) {
                onTrailers(parseTrailers(f.data));
              }
            }
          }
          break;
        }

        const newBuffer = new Uint8Array(buffer.length + value.length);
        newBuffer.set(buffer);
        newBuffer.set(value, buffer.length);
        buffer = newBuffer;

        const decodeResult = decodeFrames(buffer);
        buffer = new Uint8Array(decodeResult.remaining);
        console.log('[GrpcWebTransport] streamingJson: decoded frames:', decodeResult.frames.length, 'remaining:', decodeResult.remaining.length);

        for (const f of decodeResult.frames) {
          if (f.flags === FRAME_DATA) {
            const jsonStr = new TextDecoder().decode(f.data);
            console.log('[GrpcWebTransport] streamingJson: yielding data frame');
            yield JSON.parse(jsonStr) as Resp;
          } else if (f.flags === FRAME_TRAILER) {
            const trailers = parseTrailers(f.data);
            console.log('[GrpcWebTransport] streamingJson: got trailers', trailers);
            onTrailers(trailers);

            const status = trailers['grpc-status'];
            if (status && parseInt(status, 10) !== StatusCode.OK) {
              const code = parseInt(status, 10);
              const message = trailers['grpc-message'] || 'Unknown error';
              throw new GrpcError(code, decodeURIComponent(message), trailers);
            }
          }
        }
      }
    } catch (error) {
      clearTimeout(timeoutId);
      console.error('[GrpcWebTransport] streamingJson: error', error);
      if (error instanceof GrpcError) {
        throw error;
      }
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new GrpcError(StatusCode.DEADLINE_EXCEEDED, `Request timeout after ${timeoutMs}ms`, {});
        }
        throw new GrpcError(StatusCode.UNAVAILABLE, error.message, {});
      }
      throw error;
    }
  }

  close(): void {
    this.closed = true;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get url(): string {
    return this.baseUrl;
  }
}
