/**
 * Streaming Transport for gRPC-Web over DataChannel
 *
 * Extends the base DataChannelTransport from cf-wbrtc-auth
 * with server streaming support.
 */

import {
  RequestEnvelope,
  ResponseEnvelope,
  encodeRequest,
  decodeResponse,
  isErrorResponse,
  getError,
  StatusCode,
  isStreamMessage,
  decodeStreamMessage,
  StreamFlag,
} from './codec/envelope';
import { decodeFrames, parseTrailers, FRAME_DATA, FRAME_TRAILER } from './codec/frame';

export interface CallOptions {
  timeout?: number;
  headers?: Record<string, string>;
}

export interface UnaryResponse<T> {
  message: T;
  headers: Record<string, string>;
  trailers: Record<string, string>;
}

export class GrpcError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly trailers: Record<string, string>
  ) {
    super(message);
    this.name = 'GrpcError';
  }
}

interface PendingRequest {
  resolve: (response: ResponseEnvelope) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

export interface StreamingResponse<T> {
  headers: Record<string, string>;
  trailers: Record<string, string>;
  messages: AsyncIterable<T>;
}

interface PendingStreamRequest {
  onMessage: (data: Uint8Array) => void;
  onEnd: (trailers: Record<string, string>) => void;
  onError: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

/**
 * Streaming-enabled DataChannel Transport for gRPC-Web over WebRTC
 */
export class StreamingTransport {
  private dataChannel: RTCDataChannel;
  private pendingRequests = new Map<string, PendingRequest>();
  private pendingStreamRequests = new Map<string, PendingStreamRequest>();
  private requestIdCounter = 0;
  private closed = false;

  constructor(dataChannel: RTCDataChannel) {
    this.dataChannel = dataChannel;
    this.dataChannel.binaryType = 'arraybuffer';
    this.dataChannel.addEventListener('message', this.handleMessage.bind(this));
    this.dataChannel.addEventListener('close', this.handleClose.bind(this));
    this.dataChannel.addEventListener('error', this.handleError.bind(this));
  }

  /**
   * Perform a unary RPC call
   */
  async unary<Req, Resp>(
    path: string,
    request: Req,
    serialize: (msg: Req) => Uint8Array,
    deserialize: (data: Uint8Array) => Resp,
    options?: CallOptions
  ): Promise<UnaryResponse<Resp>> {
    const messageBytes = serialize(request);
    const requestId = this.generateRequestId();
    const headers = {
      'x-request-id': requestId,
      ...(options?.headers || {}),
    };

    const envelope: RequestEnvelope = {
      path,
      headers,
      message: messageBytes,
    };

    const responseEnvelope = await this.call(envelope, options);

    if (responseEnvelope.messages.length === 0) {
      throw new Error('No response message received for unary call');
    }
    if (responseEnvelope.messages.length > 1) {
      throw new Error(
        `Expected single response message, got ${responseEnvelope.messages.length}`
      );
    }

    const message = deserialize(responseEnvelope.messages[0]);

    return {
      message,
      headers: responseEnvelope.headers,
      trailers: responseEnvelope.trailers,
    };
  }

  /**
   * Perform a server streaming RPC call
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

    const messageBytes = serialize(request);
    const requestId = this.generateRequestId(true); // streaming prefix
    const headers = {
      'x-request-id': requestId,
      ...(options?.headers || {}),
    };

    const envelope: RequestEnvelope = {
      path,
      headers,
      message: messageBytes,
    };

    const timeoutMs = options?.timeout || 300000; // 5 minutes for streaming

    const messageQueue: Resp[] = [];
    let resolveNext: ((value: IteratorResult<Resp>) => void) | null = null;
    let streamEnded = false;
    let streamError: Error | null = null;
    let trailers: Record<string, string> = {};

    const timeout = setTimeout(() => {
      this.pendingStreamRequests.delete(requestId);
      streamError = new Error(`Request timeout after ${timeoutMs}ms`);
      streamEnded = true;
      if (resolveNext) {
        resolveNext({ done: true, value: undefined });
      }
    }, timeoutMs);

    this.pendingStreamRequests.set(requestId, {
      onMessage: (data: Uint8Array) => {
        try {
          const message = deserialize(data);
          if (resolveNext) {
            const resolve = resolveNext;
            resolveNext = null;
            resolve({ done: false, value: message });
          } else {
            messageQueue.push(message);
          }
        } catch (err) {
          streamError = err instanceof Error ? err : new Error(String(err));
        }
      },
      onEnd: (endTrailers: Record<string, string>) => {
        clearTimeout(timeout);
        trailers = endTrailers;
        streamEnded = true;

        const status = endTrailers['grpc-status'];
        if (status && parseInt(status, 10) !== StatusCode.OK) {
          const code = parseInt(status, 10);
          const message = endTrailers['grpc-message'] || 'Unknown error';
          streamError = new GrpcError(code, message, endTrailers);
        }

        if (resolveNext) {
          const resolve = resolveNext;
          resolveNext = null;
          resolve({ done: true, value: undefined });
        }
      },
      onError: (error: Error) => {
        clearTimeout(timeout);
        this.pendingStreamRequests.delete(requestId);
        streamError = error;
        streamEnded = true;
        if (resolveNext) {
          const resolve = resolveNext;
          resolveNext = null;
          resolve({ done: true, value: undefined });
        }
      },
      timeout,
    });

    const encodedRequest = encodeRequest(envelope);
    try {
      this.dataChannel.send(encodedRequest as unknown as ArrayBuffer);
    } catch (error) {
      clearTimeout(timeout);
      this.pendingStreamRequests.delete(requestId);
      throw error;
    }

    const asyncIterator: AsyncIterator<Resp> = {
      next: (): Promise<IteratorResult<Resp>> => {
        if (messageQueue.length > 0) {
          return Promise.resolve({ done: false, value: messageQueue.shift()! });
        }

        if (streamEnded) {
          if (streamError) {
            return Promise.reject(streamError);
          }
          return Promise.resolve({ done: true, value: undefined });
        }

        return new Promise((resolve) => {
          resolveNext = resolve;
        });
      },
    };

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

  /**
   * Low-level call method
   */
  async call(envelope: RequestEnvelope, options?: CallOptions): Promise<ResponseEnvelope> {
    if (this.closed) {
      throw new Error('Transport is closed');
    }

    const requestId = envelope.headers['x-request-id'];
    if (!requestId) {
      throw new Error('Request envelope must include x-request-id header');
    }

    const timeoutMs = options?.timeout || 30000;

    const responsePromise = new Promise<ResponseEnvelope>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`Request timeout after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingRequests.set(requestId, { resolve, reject, timeout });
    });

    const encodedRequest = encodeRequest(envelope);

    try {
      this.dataChannel.send(encodedRequest as unknown as ArrayBuffer);
    } catch (error) {
      const pending = this.pendingRequests.get(requestId);
      if (pending) {
        clearTimeout(pending.timeout);
        this.pendingRequests.delete(requestId);
      }
      throw error;
    }

    const responseEnvelope = await responsePromise;

    if (isErrorResponse(responseEnvelope)) {
      const error = getError(responseEnvelope);
      if (error) {
        throw new GrpcError(error.code, error.message, responseEnvelope.trailers);
      } else {
        throw new GrpcError(
          StatusCode.UNKNOWN,
          'Unknown error',
          responseEnvelope.trailers
        );
      }
    }

    return responseEnvelope;
  }

  close(): void {
    if (this.closed) {
      return;
    }

    this.closed = true;

    const error = new Error('Transport closed');
    for (const [, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pendingRequests.clear();

    for (const [, pending] of this.pendingStreamRequests.entries()) {
      clearTimeout(pending.timeout);
      pending.onError(error);
    }
    this.pendingStreamRequests.clear();

    if (this.dataChannel.readyState === 'open') {
      this.dataChannel.close();
    }
  }

  private generateRequestId(isStreaming = false): string {
    this.requestIdCounter++;
    const prefix = isStreaming ? 'stream' : 'req';
    return `${prefix}-${Date.now()}-${this.requestIdCounter}`;
  }

  private handleMessage(event: MessageEvent): void {
    if (this.closed) {
      return;
    }

    const data = new Uint8Array(event.data as ArrayBuffer);

    try {
      // Only check for stream message if we have pending stream requests
      // This avoids false positives where Unary response headers contain "x-request-id"
      const hasStreamRequests = this.pendingStreamRequests.size > 0;
      const isStream = hasStreamRequests && isStreamMessage(data);
      console.log('[StreamingTransport] handleMessage:', {
        dataLength: data.length,
        hasStreamRequests,
        pendingStreamIds: Array.from(this.pendingStreamRequests.keys()),
        pendingUnaryIds: Array.from(this.pendingRequests.keys()),
        isStream,
      });

      if (isStream) {
        this.handleStreamMessage(data);
        return;
      }

      const responseEnvelope = decodeResponse(data);
      const requestId = responseEnvelope.headers['x-request-id'];
      console.log('[StreamingTransport] decoded response, requestId:', requestId);
      if (!requestId) {
        console.error('Received response without x-request-id header');
        return;
      }

      // Check unary requests first
      const pending = this.pendingRequests.get(requestId);
      if (pending) {
        clearTimeout(pending.timeout);
        this.pendingRequests.delete(requestId);
        pending.resolve(responseEnvelope);
        return;
      }

      // Check streaming requests - initial response with headers
      const streamPending = this.pendingStreamRequests.get(requestId);
      if (streamPending) {
        // For streaming, the initial response may contain data frames
        if (responseEnvelope.messages.length > 0) {
          for (const msg of responseEnvelope.messages) {
            streamPending.onMessage(msg);
          }
        }
        // Check trailers for end of stream
        const status = responseEnvelope.trailers['grpc-status'];
        if (status !== undefined) {
          this.pendingStreamRequests.delete(requestId);
          streamPending.onEnd(responseEnvelope.trailers);
        }
        return;
      }

      console.warn(`Received response for unknown request ID: ${requestId}`);
    } catch (error) {
      console.error('Failed to decode response:', error);
    }
  }

  private handleStreamMessage(data: Uint8Array): void {
    try {
      const streamMsg = decodeStreamMessage(data);
      console.log('[StreamingTransport] handleStreamMessage:', {
        requestId: streamMsg.requestId,
        flag: streamMsg.flag,
        dataLength: streamMsg.data.length,
        pendingStreamIds: Array.from(this.pendingStreamRequests.keys()),
      });

      const pending = this.pendingStreamRequests.get(streamMsg.requestId);

      if (!pending) {
        console.warn(`[StreamingTransport] stream message for unknown request ID: ${streamMsg.requestId}`);
        return;
      }

      if (streamMsg.flag === StreamFlag.DATA) {
        const { frames } = decodeFrames(streamMsg.data);
        console.log('[StreamingTransport] DATA frames:', frames.length);
        for (const frame of frames) {
          if (frame.flags === FRAME_DATA) {
            console.log('[StreamingTransport] calling onMessage with', frame.data.length, 'bytes');
            pending.onMessage(frame.data);
          }
        }
      } else if (streamMsg.flag === StreamFlag.END) {
        console.log('[StreamingTransport] END raw data hex:', Array.from(streamMsg.data.slice(0, 50)).map(b => b.toString(16).padStart(2, '0')).join(' '));

        // Try to parse as gRPC-Web frames first
        const { frames, remaining } = decodeFrames(streamMsg.data);
        let trailers: Record<string, string> = {};

        console.log('[StreamingTransport] END frames count:', frames.length, 'remaining:', remaining.length);

        // If no frames decoded but we have remaining data, it might be raw trailers
        // Server may send trailers directly without gRPC-Web frame wrapping
        if (frames.length === 0 && remaining.length > 0) {
          console.log('[StreamingTransport] No frames, trying to parse remaining as raw trailers');
          // Check if it starts with a 4-byte length prefix (Unary-style)
          if (remaining.length >= 5) {
            const view = new DataView(remaining.buffer, remaining.byteOffset);
            const firstByte = remaining[0];
            // If first byte looks like a length field (00 00 00 xx), parse as length-prefixed
            if (firstByte === 0x00 && remaining[1] === 0x00 && remaining[2] === 0x00) {
              const len = view.getUint32(0, false);
              console.log('[StreamingTransport] Detected length-prefixed format, len:', len);
              if (4 + len <= remaining.length) {
                const trailerData = remaining.slice(4, 4 + len);
                trailers = parseTrailers(trailerData);
                console.log('[StreamingTransport] Parsed raw trailers:', trailers);
              }
            } else {
              // Try parsing as raw trailer text
              trailers = parseTrailers(remaining);
              console.log('[StreamingTransport] Parsed as raw trailer text:', trailers);
            }
          }
        } else {
          for (const frame of frames) {
            console.log('[StreamingTransport] END frame:', { flags: frame.flags, dataLength: frame.data.length });
            if (frame.flags === FRAME_TRAILER) {
              trailers = parseTrailers(frame.data);
            } else if (frame.flags === FRAME_DATA) {
              // END message might also contain data
              console.log('[StreamingTransport] END has DATA frame, calling onMessage');
              pending.onMessage(frame.data);
            }
          }
        }

        console.log('[StreamingTransport] END, trailers:', trailers);
        this.pendingStreamRequests.delete(streamMsg.requestId);
        pending.onEnd(trailers);
      }
    } catch (error) {
      console.error('[StreamingTransport] Failed to handle stream message:', error);
    }
  }

  private handleClose(): void {
    if (this.closed) {
      return;
    }

    const error = new Error('DataChannel closed');
    for (const [, pending] of this.pendingRequests.entries()) {
      clearTimeout(pending.timeout);
      pending.reject(error);
    }
    this.pendingRequests.clear();

    for (const [, pending] of this.pendingStreamRequests.entries()) {
      clearTimeout(pending.timeout);
      pending.onError(error);
    }
    this.pendingStreamRequests.clear();

    this.closed = true;
  }

  private handleError(event: Event): void {
    console.error('DataChannel error:', event);
  }

  get channel(): RTCDataChannel {
    return this.dataChannel;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  get pendingCount(): number {
    return this.pendingRequests.size + this.pendingStreamRequests.size;
  }
}

export { StatusCode };
